//! The Rust port of `src/partialJson.ts`.
//!
//! Indexes the text the way JavaScript does, in UTF-16 code units, so a cut
//! string and a `\u` escape land on the same character the original keeps.

#![forbid(unsafe_code)]

use serde_json::{Map, Value};

use crate::js;

fn is_js_space(unit: u16) -> bool {
    matches!(
        unit,
        0x09 | 0x0A
            | 0x0B
            | 0x0C
            | 0x0D
            | 0x20
            | 0xA0
            | 0x1680
            | 0x2028
            | 0x2029
            | 0x202F
            | 0x205F
            | 0x3000
            | 0xFEFF
            | 0x2000..=0x200A
    )
}

fn escape_unit(next: u16) -> u16 {
    match next {
        0x6E => 0x0A,
        0x74 => 0x09,
        0x72 => 0x0D,
        0x62 => 0x08,
        0x66 => 0x0C,
        other => other,
    }
}

/// `parseInt(hex, 16)` on exactly the four units after `\u`, which stops at the first non-hex digit.
fn parse_hex4(units: &[u16]) -> u16 {
    let mut value: i32 = 0;
    let mut seen = false;
    for &unit in units.iter().take(4) {
        let digit = match unit {
            0x30..=0x39 => unit - 0x30,
            0x61..=0x66 => unit - 0x61 + 10,
            0x41..=0x46 => unit - 0x41 + 10,
            _ => break,
        };
        seen = true;
        value = value * 16 + i32::from(digit);
    }
    if seen { value as u16 } else { 0 }
}

struct Parser<'a> {
    raw: &'a [u16],
    i: usize,
}

impl<'a> Parser<'a> {
    fn skip_space(&mut self) {
        while self.raw.get(self.i).is_some_and(|&unit| is_js_space(unit)) {
            self.i += 1;
        }
    }

    /// The JS `readString`: a cut-off string keeps every unit that arrived.
    fn read_string(&mut self) -> (Vec<u16>, bool) {
        self.i += 1;
        let mut value = Vec::new();
        while self.i < self.raw.len() {
            let unit = self.raw[self.i];
            if unit == u16::from(b'"') {
                self.i += 1;
                return (value, true);
            }
            if unit == u16::from(b'\\') {
                let Some(&next) = self.raw.get(self.i + 1) else {
                    break;
                };
                if next == u16::from(b'u') {
                    if self.raw.len().saturating_sub(self.i + 2) < 4 {
                        break;
                    }
                    value.push(parse_hex4(&self.raw[self.i + 2..self.i + 6]));
                    self.i += 6;
                    continue;
                }
                value.push(escape_unit(next));
                self.i += 2;
                continue;
            }
            value.push(unit);
            self.i += 1;
        }
        self.i = self.raw.len();
        (value, false)
    }

    /// Numbers, booleans, null, arrays and objects, and only once the token is complete.
    fn read_other(&mut self) -> Option<Value> {
        let start = self.i;
        let mut depth: i32 = 0;
        let mut in_string = false;
        while self.i < self.raw.len() {
            let unit = self.raw[self.i];
            if in_string {
                if unit == u16::from(b'\\') {
                    self.i += 1;
                } else if unit == u16::from(b'"') {
                    in_string = false;
                }
            } else if unit == u16::from(b'"') {
                in_string = true;
            } else if unit == u16::from(b'[') || unit == u16::from(b'{') {
                depth += 1;
            } else if unit == u16::from(b']') || unit == u16::from(b'}') {
                if depth == 0 {
                    break;
                }
                depth -= 1;
            } else if unit == u16::from(b',') && depth == 0 {
                break;
            }
            self.i += 1;
        }
        if self.i >= self.raw.len() {
            return None;
        }
        let text = String::from_utf16_lossy(&self.raw[start..self.i]);
        serde_json::from_str(&text).ok()
    }
}

/// Port of `parsePartialObject` (`src/partialJson.ts:8`).
pub fn parse_partial_object(raw: String) -> Result<Value, String> {
    let units: Vec<u16> = raw.encode_utf16().collect();
    let mut parser = Parser { raw: &units, i: 0 };
    let Some(start) = units.iter().position(|&unit| unit == u16::from(b'{')) else {
        return Ok(Value::Object(Map::new()));
    };
    parser.i = start + 1;
    let mut out = Map::new();

    while parser.i < units.len() {
        parser.skip_space();
        if parser.raw.get(parser.i) != Some(&u16::from(b'"')) {
            break;
        }
        let (key, key_done) = parser.read_string();
        if !key_done {
            break;
        }
        parser.skip_space();
        if parser.raw.get(parser.i) != Some(&u16::from(b':')) {
            break;
        }
        parser.i += 1;
        parser.skip_space();
        if parser.i >= units.len() {
            break;
        }
        if parser.raw[parser.i] == u16::from(b'"') {
            let (value, done) = parser.read_string();
            out.insert(string_key(&key), js::utf16_string(&value));
            if !done {
                break;
            }
        } else {
            let Some(value) = parser.read_other() else {
                break;
            };
            out.insert(string_key(&key), value);
        }
        parser.skip_space();
        if parser.raw.get(parser.i) != Some(&u16::from(b',')) {
            break;
        }
        parser.i += 1;
    }
    Ok(Value::Object(out))
}

fn string_key(units: &[u16]) -> String {
    String::from_utf16(units).unwrap_or_else(|_| String::from_utf16_lossy(units))
}
