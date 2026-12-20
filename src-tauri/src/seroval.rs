//! Minimal decoder for seroval "cross JSON", the wire format TanStack Start
//! server functions answer with. It covers every node a mailbox document can
//! contain (objects, arrays, strings, numbers, constants, dates, back-references)
//! and rejects anything else instead of guessing.

use serde_json::{Map, Number, Value};
use std::collections::HashMap;

pub fn decode(node: &Value) -> Result<Value, String> {
    let mut refs = HashMap::new();
    walk(node, &mut refs, 0)
}

fn walk(node: &Value, refs: &mut HashMap<u64, Value>, depth: usize) -> Result<Value, String> {
    if depth > 256 {
        return Err("seroval: nesting too deep".into());
    }
    let t = node.get("t").and_then(Value::as_u64).ok_or("seroval: node without type")?;
    let id = node.get("i").and_then(Value::as_u64);
    let out = match t {
        0 => match node.get("s") {
            Some(Value::Number(n)) => Value::Number(n.clone()),
            _ => return Err("seroval: bad number".into()),
        },
        1 => Value::String(unescape(node.get("s").and_then(Value::as_str).ok_or("seroval: bad string")?)),
        2 => match node.get("s").and_then(Value::as_u64) {
            Some(0) | Some(1) => Value::Null,
            Some(2) => Value::Bool(true),
            Some(3) => Value::Bool(false),
            Some(4) => Value::Number(Number::from(0)),
            Some(5..=7) => Value::Null, // ±Infinity / NaN have no JSON form
            _ => return Err("seroval: bad constant".into()),
        },
        4 => {
            let i = id.ok_or("seroval: reference without id")?;
            return refs.get(&i).cloned().ok_or_else(|| "seroval: dangling reference".into());
        }
        5 => Value::String(node.get("s").and_then(Value::as_str).unwrap_or_default().to_string()),
        9 => {
            let items = node.get("a").and_then(Value::as_array).ok_or("seroval: bad array")?;
            let mut v = Vec::with_capacity(items.len());
            for item in items {
                v.push(if item.is_null() { Value::Null } else { walk(item, refs, depth + 1)? });
            }
            Value::Array(v)
        }
        10 | 11 => {
            let p = node.get("p").ok_or("seroval: object without properties")?;
            let keys = p.get("k").and_then(Value::as_array).ok_or("seroval: bad keys")?;
            let vals = p.get("v").and_then(Value::as_array).ok_or("seroval: bad values")?;
            let mut m = Map::new();
            for (k, v) in keys.iter().zip(vals) {
                let key = unescape(k.as_str().ok_or("seroval: bad key")?);
                m.insert(key, walk(v, refs, depth + 1)?);
            }
            Value::Object(m)
        }
        other => return Err(format!("seroval: unsupported node type {other}")),
    };
    if let Some(i) = id {
        refs.insert(i, out.clone());
    }
    Ok(out)
}

/// Reverses seroval's JS string escaping (\n, \", \\, \xHH, \uHHHH, …).
pub fn unescape(s: &str) -> String {
    if !s.contains('\\') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match it.next() {
            Some('n') => out.push('\n'),
            Some('r') => out.push('\r'),
            Some('t') => out.push('\t'),
            Some('b') => out.push('\u{8}'),
            Some('f') => out.push('\u{c}'),
            Some('v') => out.push('\u{b}'),
            Some('0') => out.push('\0'),
            Some('x') => {
                let h: String = it.by_ref().take(2).collect();
                out.extend(u32::from_str_radix(&h, 16).ok().and_then(char::from_u32));
            }
            Some('u') => {
                let h: String = it.by_ref().take(4).collect();
                let hi = u32::from_str_radix(&h, 16).unwrap_or(0xfffd);
                if (0xd800..0xdc00).contains(&hi) && it.peek() == Some(&'\\') {
                    let mut look = it.clone();
                    look.next();
                    if look.next() == Some('u') {
                        let l: String = look.by_ref().take(4).collect();
                        if let Ok(lo) = u32::from_str_radix(&l, 16) {
                            if (0xdc00..0xe000).contains(&lo) {
                                it = look;
                                out.extend(char::from_u32(0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00)));
                                continue;
                            }
                        }
                    }
                }
                out.push(char::from_u32(hi).unwrap_or('\u{fffd}'));
            }
            Some(other) => out.push(other),
            None => out.push('\\'),
        }
    }
    out
}

/// Unwraps a server-function envelope `{ result, error, context }`.
pub fn result_of(body: &str) -> Result<Value, String> {
    let raw: Value = serde_json::from_str(body).map_err(|_| "seroval: response is not JSON".to_string())?;
    let v = decode(&raw)?;
    if let Some(err) = v.get("error").filter(|e| !e.is_null()) {
        return Err(format!("server error: {}", err.get("message").and_then(Value::as_str).unwrap_or("unknown")));
    }
    Ok(v.get("result").cloned().unwrap_or(v))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Produced by seroval 1.6 (the server's version): shared refs, escapes, constants, dates.
    const EDGE: &str = r#"{"t":10,"i":0,"p":{"k":["result","error","context"],"v":[{"t":10,"i":1,"p":{"k":["a","d","n"],"v":[{"t":9,"i":2,"a":[{"t":10,"i":3,"p":{"k":["name","email"],"v":[{"t":1,"s":"Maya \\x3CChen>"},{"t":1,"s":"maya@acme.test"}]},"o":0},{"t":4,"i":3},{"t":2,"s":0},{"t":2,"s":1},{"t":2,"s":2},{"t":2,"s":3},{"t":0,"s":1.5},{"t":2,"s":4},{"t":2,"s":7},{"t":1,"s":"line\\nbreak \\\"q\\\" \\\\ \\x3C/script> \\u2028 é 😀"}],"o":0},{"t":5,"i":4,"s":"1970-01-01T00:00:00.000Z"},{"t":10,"i":5,"p":{"k":["x"],"v":[{"t":10,"i":6,"p":{"k":[],"v":[]},"o":0}]},"o":0}]},"o":0},{"t":2,"s":1},{"t":10,"i":7,"p":{"k":[],"v":[]},"o":0}]},"o":0}"#;

    #[test]
    fn decodes_edge_cases() {
        let r = result_of(EDGE).unwrap();
        let a = r["a"].as_array().unwrap();
        assert_eq!(a[0]["name"], "Maya <Chen>");
        assert_eq!(a[1], a[0], "back-reference resolves to the same value");
        assert_eq!(a[2], Value::Null);
        assert_eq!(a[4], Value::Bool(true));
        assert_eq!(a[5], Value::Bool(false));
        assert_eq!(a[6].as_f64(), Some(1.5));
        assert_eq!(a[9], "line\nbreak \"q\" \\ </script> \u{2028} é 😀");
        assert_eq!(r["d"], "1970-01-01T00:00:00.000Z");
    }

    #[test]
    fn decodes_a_real_bootstrap_response() {
        let r = result_of(include_str!("../fixtures/bootstrap-sample.json")).unwrap();
        let threads = r["threads"].as_array().unwrap();
        assert!(!threads.is_empty());
        assert!(threads.iter().all(|t| t["messages"].is_array() && t["id"].is_string()));
        assert!(r["aliases"].as_array().unwrap().iter().all(|a| a["email"].as_str().unwrap().ends_with("@example.com")));
    }

    #[test]
    fn surfaces_server_errors_and_rejects_garbage() {
        let err = r#"{"t":10,"i":0,"p":{"k":["result","error"],"v":[{"t":2,"s":1},{"t":10,"i":1,"p":{"k":["message"],"v":[{"t":1,"s":"nope"}]},"o":0}]},"o":0}"#;
        assert_eq!(result_of(err).unwrap_err(), "server error: nope");
        assert!(result_of("not json").is_err());
        assert!(decode(&serde_json::json!({"t": 99})).is_err());
        assert!(decode(&serde_json::json!({"t": 4, "i": 42})).is_err());
    }

    #[test]
    fn unescapes_surrogate_pairs() {
        assert_eq!(unescape("\\ud83d\\ude00"), "😀");
        assert_eq!(unescape("plain"), "plain");
    }
}
