#!/usr/bin/env python3
import io
p = '/home/z/my-project/Aurora/crates/aurora-core/src/traits/sealed_kv.rs'
s = io.open(p, encoding='utf-8').read()
# Rust 目标形: "{\"title\":\"会议\"}".as_bytes()  （Rust 内 JSON 转义串）
pairs = [
 ('br#"{"title":"会议"}"#',        '"{\\"title\\":\\"会议\\"}".as_bytes()'),
 ('br#"{"text":"买牛奶"}"#',        '"{\\"text\\":\\"买牛奶\\"}".as_bytes()'),
 ('br#"{"days":30}"#',             '"{\\"days\\":30}".as_bytes()'),
 ('br#"{"query":"tag:#x"}"#',      '"{\\"query\\":\\"tag:#x\\"}".as_bytes()'),
 ('br#"{"url":"https://a"}"#',      '"{\\"url\\":\\"https://a\\"}".as_bytes()'),
 ('br#"{"suggestion":"..."}"#',     '"{\\"suggestion\\":\\"...\\"}".as_bytes()'),
 ('br#"{"bg":"#000"}"#',           '"{\\"bg\\":\\"#000\\"}".as_bytes()'),
]
for a, b in pairs:
    assert a in s, a
    s = s.replace(a, b, 1)
io.open(p, 'w', encoding='utf-8').write(s)
print('ASCII-FIX OK')
