# -*- coding: utf-8 -*-
"""GM028 中英文文案表（i18n.text）标准逻辑：文案键值表、语言切换、持久化恢复、变更通知、批量注册、变量替换与回退。"""
import copy
import json

VERSION = "1.1.0"
DEFAULT_LANGUAGES = {"zh-CN": "中文", "en": "English"}


class TextTable:
    def __init__(self, languages=None, default_language="zh-CN", options=None):
        options = options or {}
        self.languages = dict(languages or DEFAULT_LANGUAGES)
        self.default_language = default_language or ("zh-CN" if "zh-CN" in self.languages else (next(iter(self.languages), "zh-CN")))
        if self.default_language not in self.languages:
            self.languages[self.default_language] = self.default_language
        self.language = self.default_language
        self.texts = {}
        self.misses = 0
        self.revision = 0
        self._listeners = []
        self.storage = options.get("storage")
        self.storage_key = options.get("storage_key") or options.get("storageKey") or ""
        if self.storage is not None and self.storage_key:
            self.restore_language(self.storage, self.storage_key)

    def register_text(self, key, values):
        if not isinstance(key, str) or not key.strip() or not isinstance(values, dict):
            return {"ok": False, "reason": "invalid_text"}
        key = key.strip()
        cur = dict(self.texts.get(key) or {})
        changed = key not in self.texts
        for lang, val in values.items():
            if not isinstance(val, str):
                continue
            lang = str(lang)
            if cur.get(lang) != val:
                cur[lang] = val
                changed = True
            if lang not in self.languages:
                self.languages[lang] = lang
        self.texts[key] = cur
        if changed:
            self.revision += 1
        return {"ok": True, "key": key, "languages": sorted(cur.keys())}

    def register_batch(self, texts):
        if not isinstance(texts, dict):
            return {"ok": False, "reason": "invalid_batch", "count": 0, "skipped": 0}
        count = skipped = 0
        for key, values in texts.items():
            r = self.register_text(key, values)
            if r.get("ok"):
                count += 1
            else:
                skipped += 1
        return {"ok": True, "count": count, "skipped": skipped}

    def has_key(self, key):
        return key in self.texts

    def unregister_text(self, key):
        if key not in self.texts:
            return {"ok": False, "reason": "missing_key", "key": key}
        del self.texts[key]
        self.revision += 1
        return {"ok": True, "key": key}

    def list_languages(self):
        return sorted(self.languages.keys())

    def list_language_options(self):
        return [{"code": code, "label": label} for code, label in self.languages.items()]

    def current_language(self):
        return self.language

    def set_language(self, lang, opts=None):
        opts = opts or {}
        if lang not in self.languages:
            return {"ok": False, "reason": "unknown_language", "language": self.language}
        prev = self.language
        changed = prev != lang
        if changed:
            self.language = lang
            self.revision += 1
        if opts.get("persist", True) is not False:
            self.persist_language(self.storage, self.storage_key)
        if changed and opts.get("silent") is not True:
            self._emit({"type": "language", "language": lang, "previous": prev, "revision": self.revision})
        return {"ok": True, "language": lang, "changed": changed}

    def toggle_language(self):
        codes = list(self.languages.keys())
        if not codes:
            return {"ok": False, "reason": "no_language", "language": self.language}
        i = codes.index(self.language) if self.language in codes else -1
        return self.set_language(codes[(i + 1) % len(codes)])

    def on_change(self, fn):
        if not callable(fn):
            return lambda: None
        self._listeners.append(fn)

        def unsubscribe():
            try:
                self._listeners.remove(fn)
            except ValueError:
                pass
        return unsubscribe

    def _emit(self, event):
        for fn in list(self._listeners):
            try:
                fn(event)
            except Exception:
                pass

    def fallback(self, key, lang=None):
        return self.get_text(key, lang)

    def get_text(self, key, lang=None, vars=None):
        use = lang or self.language
        entry = self.texts.get(key)
        if entry is None:
            self.misses += 1
            return key
        text = entry.get(use)
        if text is None:
            text = entry.get(self.default_language)
        if text is None:
            text = key
        if vars and isinstance(text, str):
            for k, v in vars.items():
                text = text.replace("{" + str(k) + "}", str(v))
        return text

    def t(self, key, vars=None, lang=None):
        return self.get_text(key, lang, vars)

    def list_texts(self, lang=None):
        use = lang or self.language
        return {k: self.get_text(k, use) for k in sorted(self.texts.keys())}

    def export_texts(self):
        out = {}
        for key, values in self.texts.items():
            out[key] = {str(lang): val for lang, val in values.items() if isinstance(val, str)}
        return copy.deepcopy(out)

    @staticmethod
    def _storage_get(storage, key):
        if isinstance(storage, dict):
            return storage.get(key)
        if hasattr(storage, "get_item"):
            return storage.get_item(key)
        if hasattr(storage, "getItem"):
            return storage.getItem(key)
        return None

    @staticmethod
    def _storage_set(storage, key, value):
        if isinstance(storage, dict):
            storage[key] = value
            return True
        if hasattr(storage, "set_item"):
            storage.set_item(key, value)
            return True
        if hasattr(storage, "setItem"):
            storage.setItem(key, value)
            return True
        raise TypeError("storage_not_supported")

    def restore_language(self, storage=None, key=None):
        st = storage if storage is not None else self.storage
        k = key or self.storage_key
        if st is None or not k:
            return {"ok": False, "reason": "no_storage", "language": self.language}
        try:
            raw = self._storage_get(st, k)
        except Exception:
            return {"ok": False, "reason": "storage_error", "language": self.language}
        if raw is None or raw == "":
            return {"ok": False, "reason": "empty", "language": self.language}
        if raw not in self.languages:
            return {"ok": False, "reason": "unknown_language", "language": self.language}
        if raw != self.language:
            prev = self.language
            self.language = raw
            self.revision += 1
            self._emit({"type": "language", "language": raw, "previous": prev, "revision": self.revision, "source": "restore"})
        return {"ok": True, "language": raw}

    def persist_language(self, storage=None, key=None):
        st = storage if storage is not None else self.storage
        k = key or self.storage_key
        if st is None or not k:
            return {"ok": False, "reason": "no_storage"}
        try:
            self._storage_set(st, k, self.language)
            return {"ok": True, "key": k, "language": self.language}
        except Exception:
            return {"ok": False, "reason": "storage_error", "key": k}

    def view_state(self):
        return {
            "language": self.language,
            "default_language": self.default_language,
            "languages": self.list_languages(),
            "keys": len(self.texts),
            "misses": self.misses,
            "revision": self.revision,
            "listeners": len(self._listeners),
        }


def demo():
    store = {}
    c = TextTable(options={"storage": store, "storage_key": "gm028.demo.lang"})
    c.register_batch({
        "start": {"zh-CN": "开始游戏", "en": "Start Game"},
        "score": {"zh-CN": "得分：{score}", "en": "Score: {score}"},
    })
    zh = c.get_text("start")
    c.set_language("en")
    en = c.get_text("start")
    restored = TextTable(options={"storage": store, "storage_key": "gm028.demo.lang"})
    return {"zh": zh, "en": en, "restored_language": restored.language, "state": c.view_state()}


if __name__ == "__main__":
    print(json.dumps(demo(), ensure_ascii=False, indent=2))