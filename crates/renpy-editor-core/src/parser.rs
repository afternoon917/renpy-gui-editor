use crate::model::{BlockEditPatch, BlockKind, MenuChoice, ScriptBlock};

fn leading_spaces(line: &str) -> usize {
    let mut count = 0usize;
    for ch in line.chars() {
        match ch {
            ' ' => count += 1,
            '\t' => count += 4,
            _ => break,
        }
    }
    count
}

fn split_lines_preserve(source: &str) -> (Vec<&str>, &'static str, bool) {
    if source.is_empty() {
        return (Vec::new(), "\n", false);
    }
    let newline = if source.contains("\r\n") { "\r\n" } else { "\n" };
    let ends_with_newline = source.ends_with('\n');
    let mut lines: Vec<&str> = source.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    if ends_with_newline {
        lines.pop();
    }
    (lines, newline, ends_with_newline)
}

fn split_patch_lines(text: &str) -> Vec<String> {
    let trimmed = if let Some(s) = text.strip_suffix("\r\n") {
        s
    } else if let Some(s) = text.strip_suffix('\n') {
        s
    } else {
        text
    };
    trimmed
        .split('\n')
        .map(|l| l.strip_suffix('\r').unwrap_or(l).to_string())
        .collect()
}

fn join_lines(lines: &[String], newline: &str, ends_with_newline: bool) -> String {
    if lines.is_empty() {
        return String::new();
    }
    let mut out = lines.join(newline);
    if ends_with_newline {
        out.push_str(newline);
    }
    out
}

/// Escapes with a meaning in Ren'Py text (`\%` `\{` `\[` `\ ` `\uXXXX`) stay verbatim in the decoded value,
/// so the form shows them as typed in the script and they can be written back unchanged.
fn is_kept_escape(rest: &str) -> bool {
    let mut chars = rest.chars();
    match chars.next() {
        Some('%' | '{' | '[' | ' ') => true,
        Some('u') => chars.next().is_some_and(|c| c.is_ascii_hexdigit()),
        _ => false,
    }
}

fn backslash_run(s: &str) -> usize {
    s.bytes().take_while(|b| *b == b'\\').count()
}

/// Parses a double- or single-quoted string starting at `s[0]`, returning (unescaped, bytes_consumed).
pub(crate) fn parse_quoted_string(s: &str) -> Option<(String, usize)> {
    let quote = s.chars().next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let mut out = String::new();
    let mut i = 1usize;
    while let Some(ch) = s[i..].chars().next() {
        if ch == '\\' {
            let run = backslash_run(&s[i..]);
            i += run;
            if is_kept_escape(&s[i..]) {
                out.push_str(&"\\".repeat(run));
                continue;
            }
            out.push_str(&"\\".repeat(run / 2));
            if run % 2 == 1 {
                let esc = s[i..].chars().next()?;
                out.push(match esc {
                    'n' => '\n',
                    't' => '\t',
                    'r' => '\r',
                    other => other,
                });
                i += esc.len_utf8();
            }
            continue;
        }
        i += ch.len_utf8();
        if ch == quote {
            return Some((out, i));
        }
        out.push(ch);
    }
    None
}

pub fn escape_renpy_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut i = 0usize;
    while let Some(ch) = s[i..].chars().next() {
        if ch == '\\' {
            let run = backslash_run(&s[i..]);
            i += run;
            let count = if is_kept_escape(&s[i..]) { run } else { run * 2 };
            out.push_str(&"\\".repeat(count));
            continue;
        }
        match ch {
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            other => out.push(other),
        }
        i += ch.len_utf8();
    }
    out
}

/// Quotes `value`, reusing the original literal verbatim when its value did not change.
fn quote_literal(value: &str, original: &str) -> String {
    if let Some((old, consumed)) = parse_quoted_string(original) {
        if old == value {
            return original[..consumed].to_string();
        }
    }
    format!("\"{}\"", escape_renpy_string(value))
}

/// Finds the last occurrence of an ASCII needle outside single/double quotes.
fn rfind_outside_quotes(s: &str, needle: &[u8]) -> Option<usize> {
    let bytes = s.as_bytes();
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut found: Option<usize> = None;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            in_quote = Some(b);
            i += 1;
            continue;
        }
        if bytes[i..].starts_with(needle) {
            found = Some(i);
            i += needle.len();
            continue;
        }
        i += 1;
    }
    found
}

/// Splits `with <transition>` from the end of a statement (outside quotes).
fn split_with_clause(s: &str) -> (&str, Option<String>) {
    if let Some(idx) = rfind_outside_quotes(s, b" with ") {
        let head = s[..idx].trim();
        let trans = s[idx + 6..].trim();
        if !trans.is_empty() {
            return (head, Some(trans.to_string()));
        }
    }
    (s.trim(), None)
}

pub(crate) fn strip_inline_comment(s: &str) -> &str {
    let bytes = s.as_bytes();
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            in_quote = Some(b);
        } else if b == b'#' {
            return s[..i].trim_end();
        }
        i += 1;
    }
    s.trim_end()
}

fn extract_keyword_string(args: &str, key: &str) -> Option<String> {
    split_top_level_args(args)
        .into_iter()
        .filter_map(split_top_level_kwarg)
        .find(|(name, _)| *name == key)
        .filter(|(_, val)| is_quoted_literal(val))
        .and_then(|(_, val)| parse_quoted_string(val))
        .map(|(v, _)| v)
}

fn parse_define_character(trimmed: &str) -> Option<BlockKind> {
    let rest = trimmed.strip_prefix("define ")?.trim();
    let (var_part, rhs_part) = rest.split_once('=')?;
    let var_name = var_part.trim();
    if var_name.is_empty() || var_name.contains('.') || var_name.contains(' ') {
        return None;
    }
    let rhs = rhs_part.trim();
    let inner = rhs.strip_prefix("Character(")?.strip_suffix(')')?.trim();
    let name_src = inner.strip_prefix("_(").map(|x| x.trim_start()).unwrap_or(inner);
    let (display_name, _consumed) = if name_src.starts_with('"') || name_src.starts_with('\'') {
        parse_quoted_string(name_src)?
    } else {
        let after_none = inner.strip_prefix("None")?;
        if after_none.is_empty() || after_none.starts_with([',', ' ', '\t']) {
            (String::new(), 4)
        } else {
            return None;
        }
    };
    let color = extract_keyword_string(inner, "color");
    let image_tag = extract_keyword_string(inner, "image");
    Some(BlockKind::DefineCharacter {
        var_name: var_name.to_string(),
        display_name,
        color,
        image_tag,
    })
}

fn parse_define_image(trimmed: &str) -> Option<BlockKind> {
    let rest = trimmed.strip_prefix("image ")?.trim();
    let (lhs, rhs) = rest.split_once('=')?;
    let mut parts = lhs.split_whitespace();
    let tag = parts.next()?.to_string();
    let attrs: Vec<String> = parts.map(|s| s.to_string()).collect();
    let expr = rhs.trim().to_string();
    Some(BlockKind::DefineImage { tag, attrs, expr })
}

fn parse_audio(trimmed: &str) -> Option<BlockKind> {
    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    if tokens.len() < 2 {
        return None;
    }
    let action = tokens[0];
    if action != "play" && action != "stop" && action != "queue" {
        return None;
    }
    let channel = tokens[1];
    if channel != "music" && channel != "sound" && channel != "voice" {
        return None;
    }
    if action == "stop" {
        let mut fadeout = None;
        if let Some(idx) = tokens.iter().position(|t| *t == "fadeout") {
            fadeout = tokens.get(idx + 1).map(|s| (*s).to_string());
        }
        return Some(BlockKind::Audio {
            action: action.to_string(),
            channel: channel.to_string(),
            file: None,
            fadein: None,
            fadeout,
            loop_audio: None,
        });
    }

    let after_channel = trimmed
        .strip_prefix(action)?
        .trim_start()
        .strip_prefix(channel)?
        .trim_start();
    let (file, consumed) = parse_quoted_string(after_channel)?;
    let tail = after_channel[consumed..].trim();
    let tail_tokens: Vec<&str> = tail.split_whitespace().collect();
    let mut fadein = None;
    let mut fadeout = None;
    let mut loop_audio = None;
    let mut i = 0;
    while i < tail_tokens.len() {
        match tail_tokens[i] {
            "fadein" => {
                fadein = tail_tokens.get(i + 1).map(|s| (*s).to_string());
                i += 2;
            }
            "fadeout" => {
                fadeout = tail_tokens.get(i + 1).map(|s| (*s).to_string());
                i += 2;
            }
            "loop" => {
                loop_audio = Some(true);
                i += 1;
            }
            "noloop" => {
                loop_audio = Some(false);
                i += 1;
            }
            _ => i += 1,
        }
    }
    Some(BlockKind::Audio {
        action: action.to_string(),
        channel: channel.to_string(),
        file: Some(file),
        fadein,
        fadeout,
        loop_audio,
    })
}

fn parse_dialogue(trimmed: &str) -> Option<BlockKind> {
    let (body, transition) = split_with_clause(trimmed);
    if body.starts_with('"') || body.starts_with('\'') {
        let (text, consumed) = parse_quoted_string(body)?;
        if body[consumed..].trim().is_empty() {
            return Some(BlockKind::Dialogue {
                speaker: None,
                attrs: Vec::new(),
                text,
                transition,
            });
        }
        return None;
    }

    // Speaker line: `<var> [attr ...] "text"`
    let first_quote = body.find(['"', '\''])?;
    let prefix = body[..first_quote].trim();
    if prefix.is_empty() {
        return None;
    }
    let prefix_tokens: Vec<&str> = prefix.split_whitespace().collect();
    let speaker = prefix_tokens[0];
    // Filter out non-dialogue Ren'Py statements that may contain quotes.
    const KEYWORDS: &[&str] = &[
        "if", "elif", "else", "while", "for", "return", "define", "default", "image", "play",
        "stop", "queue", "scene", "show", "hide", "label", "jump", "call", "menu", "python",
        "init", "screen", "transform", "style", "text", "textbutton", "add", "use", "window",
        "pause", "voice", "with", "$", "import", "from", "class", "def", "pass", "renpy",
    ];
    if KEYWORDS.contains(&speaker) || speaker.ends_with(':') || speaker.contains('=') {
        return None;
    }
    if !speaker
        .chars()
        .next()
        .map(|c| c.is_alphabetic() || c == '_')
        .unwrap_or(false)
    {
        return None;
    }
    if !speaker.chars().all(|c| c.is_alphanumeric() || c == '_') {
        return None;
    }
    let attrs: Vec<String> = prefix_tokens[1..]
        .iter()
        .take_while(|t| !t.starts_with('('))
        .map(|s| (*s).to_string())
        .collect();
    let (text, consumed) = parse_quoted_string(&body[first_quote..])?;
    if !body[first_quote + consumed..].trim().is_empty() {
        return None;
    }
    Some(BlockKind::Dialogue {
        speaker: Some(speaker.to_string()),
        attrs,
        text,
        transition,
    })
}

fn parse_single_statement(trimmed: &str) -> BlockKind {
    let no_comment = strip_inline_comment(trimmed).trim();
    if no_comment.is_empty() {
        return BlockKind::RawCode {
            summary: if trimmed.starts_with('#') {
                trimmed.to_string()
            } else {
                String::new()
            },
        };
    }

    if let Some(rest) = no_comment.strip_prefix("label ") {
        if let Some(name) = rest.strip_suffix(':') {
            let name = name.trim();
            if !name.is_empty() {
                return BlockKind::Label {
                    name: name.split('(').next().unwrap_or(name).trim().to_string(),
                };
            }
        }
    }

    if let Some(dc) = parse_define_character(no_comment) {
        return dc;
    }
    if let Some(di) = parse_define_image(no_comment) {
        return di;
    }

    if let Some(rest) = no_comment.strip_prefix("scene ") {
        let (spec, transition) = split_with_clause(rest);
        if !spec.ends_with(':') {
            return BlockKind::Scene {
                image_spec: spec.to_string(),
                transition,
            };
        }
    }

    if let Some(rest) = no_comment.strip_prefix("show ") {
        if !rest.starts_with("screen ") && !rest.starts_with("text ") && !rest.ends_with(':') {
            let (body, transition) = split_with_clause(rest);
            let (spec, position) = if let Some(idx) = rfind_outside_quotes(body, b" at ") {
                (body[..idx].trim(), Some(body[idx + 4..].trim().to_string()))
            } else {
                (body.trim(), None)
            };
            return BlockKind::Show {
                image_spec: spec.to_string(),
                position,
                transition,
            };
        }
    }

    if let Some(rest) = no_comment.strip_prefix("hide ") {
        if !rest.starts_with("screen ") && !rest.ends_with(':') {
            let (tag, transition) = split_with_clause(rest);
            return BlockKind::Hide {
                tag: tag.to_string(),
                transition,
            };
        }
    }

    if let Some(rest) = no_comment.strip_prefix("with ") {
        let effect = rest.trim();
        if !effect.is_empty() && !effect.ends_with(':') {
            return BlockKind::Transition {
                effect: effect.to_string(),
            };
        }
    }

    if let Some(audio) = parse_audio(no_comment) {
        return audio;
    }

    if let Some(rest) = no_comment.strip_prefix("jump ") {
        return BlockKind::Jump {
            target: rest.trim().to_string(),
        };
    }

    if let Some(rest) = no_comment.strip_prefix("call ") {
        if let Some(target) = extract_call_target(rest) {
            return BlockKind::Call { target };
        }
    }

    if no_comment == "return" || no_comment.starts_with("return ") {
        return BlockKind::Return;
    }

    if let Some(dlg) = parse_dialogue(no_comment) {
        return dlg;
    }

    let summary = no_comment.chars().take(72).collect::<String>();
    BlockKind::RawCode { summary }
}

fn parse_menu_block(lines: &[&str], start_idx: usize, menu_indent: usize) -> (ScriptBlock, usize) {
    let mut end_idx = start_idx;
    let mut caption: Option<String> = None;
    let mut caption_speaker: Option<String> = None;
    let mut choices: Vec<MenuChoice> = Vec::new();
    let mut i = start_idx + 1;

    // Collect the full indented body of the menu block.
    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            let mut look = i + 1;
            let mut next_is_inside = false;
            while look < lines.len() {
                let lt = lines[look].trim();
                if !lt.is_empty() && !lt.starts_with('#') {
                    next_is_inside = leading_spaces(lines[look]) > menu_indent;
                    break;
                }
                look += 1;
            }
            if next_is_inside {
                end_idx = i;
                i += 1;
                continue;
            } else {
                break;
            }
        }
        if leading_spaces(line) <= menu_indent {
            break;
        }
        end_idx = i;
        i += 1;
    }

    // Parse direct children of the menu block.
    let mut choice_indent: Option<usize> = None;
    let mut j = start_idx + 1;
    while j <= end_idx {
        let line = lines[j];
        let trimmed = strip_inline_comment(line.trim()).trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            j += 1;
            continue;
        }
        let ind = leading_spaces(line);
        if choice_indent.is_none() {
            choice_indent = Some(ind);
        }
        if Some(ind) == choice_indent {
            if (trimmed.starts_with('"') || trimmed.starts_with('\'')) && trimmed.ends_with(':') {
                if let Some((text, consumed)) = parse_quoted_string(trimmed) {
                    let mut rem = trimmed[consumed..].trim();
                    if rem.starts_with('(') {
                        if let Some(close_idx) = find_matching_paren(rem, 0) {
                            rem = rem[close_idx + 1..].trim_start();
                        }
                    }
                    let condition = rem
                        .strip_prefix("if ")
                        .map(|rest| rest.strip_suffix(':').unwrap_or(rest).trim().to_string());
                    let mut c_end = j;
                    let mut jump_target = None;
                    let mut call_target = None;
                    let mut body_indent: Option<usize> = None;
                    let mut k = j + 1;
                    while k <= end_idx {
                        let kt = strip_inline_comment(lines[k].trim()).trim();
                        if !kt.is_empty() && !kt.starts_with('#') {
                            let k_ind = leading_spaces(lines[k]);
                            if k_ind <= ind {
                                break;
                            }
                            // Only direct children of the choice are editable; nested jumps belong to their own block.
                            if k_ind == *body_indent.get_or_insert(k_ind) {
                                if let Some(t) = kt.strip_prefix("jump ") {
                                    if jump_target.is_none() {
                                        jump_target = Some(t.trim().to_string());
                                    }
                                } else if let Some(t) = kt.strip_prefix("call ") {
                                    if call_target.is_none() {
                                        call_target = extract_call_target(t);
                                    }
                                }
                            }
                            c_end = k;
                        }
                        k += 1;
                    }
                    choices.push(MenuChoice {
                        text,
                        condition,
                        start_line: j + 1,
                        end_line: c_end + 1,
                        jump_target,
                        call_target,
                    });
                    j = k;
                    continue;
                }
            } else if let Some(BlockKind::Dialogue { speaker, text, .. }) = parse_dialogue(trimmed) {
                caption = Some(text);
                caption_speaker = speaker;
            }
        }
        j += 1;
    }

    let raw_text = lines[start_idx..=end_idx].join("\n");
    (
        ScriptBlock {
            start_line: start_idx + 1,
            end_line: end_idx + 1,
            indent: menu_indent,
            raw_text,
            kind: BlockKind::Menu {
                caption,
                caption_speaker,
                choices,
            },
        },
        end_idx + 1,
    )
}

pub fn parse_script(source: &str) -> Vec<ScriptBlock> {
    let source = source.strip_prefix('\u{feff}').unwrap_or(source);
    let (lines, _nl, _ewn) = split_lines_preserve(source);
    let mut blocks = Vec::new();
    let mut i = 0usize;

    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        let no_comment = strip_inline_comment(trimmed).trim();
        let ind = leading_spaces(line);

        if trimmed.is_empty() {
            i += 1;
            continue;
        }

        // Group indented python / init python / screen / transform / style blocks as a single RawCode block.
        let is_non_story_block = no_comment == "python:"
            || (no_comment.starts_with("python ") && no_comment.ends_with(':'))
            || (no_comment.starts_with("init ") && no_comment.contains("python") && no_comment.ends_with(':'))
            || (no_comment.starts_with("screen ") && no_comment.ends_with(':'))
            || (no_comment.starts_with("transform ") && no_comment.ends_with(':'))
            || (no_comment.starts_with("style ") && no_comment.ends_with(':'));
        if is_non_story_block {
            let start = i;
            let mut end = i;
            i += 1;
            while i < lines.len() {
                let lt = lines[i].trim();
                if lt.is_empty() || lt.starts_with('#') {
                    let mut look = i + 1;
                    let mut next_is_inside = false;
                    while look < lines.len() {
                        let next_t = lines[look].trim();
                        if !next_t.is_empty() && !next_t.starts_with('#') {
                            next_is_inside = leading_spaces(lines[look]) > ind;
                            break;
                        }
                        look += 1;
                    }
                    if next_is_inside {
                        end = i;
                        i += 1;
                        continue;
                    }
                    break;
                }
                if leading_spaces(lines[i]) <= ind {
                    break;
                }
                end = i;
                i += 1;
            }
            blocks.push(ScriptBlock {
                start_line: start + 1,
                end_line: end + 1,
                indent: ind,
                raw_text: lines[start..=end].join("\n"),
                kind: BlockKind::RawCode {
                    summary: no_comment.to_string(),
                },
            });
            continue;
        }

        if no_comment == "menu:" || (no_comment.starts_with("menu ") && no_comment.ends_with(':')) {
            let (menu_block, next_i) = parse_menu_block(&lines, i, ind);
            blocks.push(menu_block);
            i = next_i;
            continue;
        }

        let kind = parse_single_statement(trimmed);
        blocks.push(ScriptBlock {
            start_line: i + 1,
            end_line: i + 1,
            indent: ind,
            raw_text: line.to_string(),
            kind,
        });
        i += 1;
    }

    blocks
}

/// Length of a Ren'Py word (identifier) at the start of `s`, 0 if there is none.
fn word_length(s: &str) -> usize {
    let is_word = |c: char| {
        c.is_ascii_alphanumeric()
            || c == '_'
            || (('\u{a0}'..='\u{fffd}').contains(&c) && !c.is_whitespace() && c != '\u{feff}')
    };
    if s.starts_with(|c: char| c.is_ascii_digit()) {
        return 0;
    }
    s.find(|c: char| !is_word(c)).unwrap_or(s.len())
}

/// Splits `name`, `.local` or `global.local` from what follows it; None if `s` has no valid label name.
fn split_label_name(s: &str) -> Option<(&str, &str)> {
    let mut len = 0usize;
    if !s.starts_with('.') {
        len = word_length(s);
        if len == 0 {
            return None;
        }
    }
    if let Some(local) = s[len..].strip_prefix('.') {
        let local_len = word_length(local);
        if local_len == 0 {
            return None;
        }
        len += 1 + local_len;
    }
    Some(s.split_at(len))
}

fn skip_paren_group(s: &str) -> Option<&str> {
    let t = s.trim_start();
    if !t.starts_with('(') {
        return Some(s);
    }
    find_matching_paren(t, 0).map(|close| &t[close + 1..])
}

/// True for `<word> ...` where `word` is followed by whitespace.
fn has_leading_word(s: &str, word: &str) -> bool {
    s.strip_prefix(word).is_some_and(|rest| rest.starts_with(char::is_whitespace))
}

fn is_valid_label_name(name: &str) -> bool {
    split_label_name(name.trim())
        .and_then(|(_, rest)| skip_paren_group(rest))
        .is_some_and(|rest| rest.trim().is_empty())
}

fn is_valid_jump_target(target: &str) -> bool {
    let t = target.trim();
    has_leading_word(t, "expression") || matches!(split_label_name(t), Some((_, "")))
}

fn is_valid_call_target(target: &str) -> bool {
    let t = target.trim();
    if has_leading_word(t, "expression") || has_leading_word(t, "screen") {
        return true;
    }
    let Some((_, after_name)) = split_label_name(t) else {
        return false;
    };
    let Some(rest) = skip_paren_group(after_name) else {
        return false;
    };
    let from = rest.trim();
    if from.is_empty() {
        return true;
    }
    let spaced = rest.starts_with(char::is_whitespace) || rest != after_name;
    spaced && has_leading_word(from, "from") && matches!(split_label_name(from[4..].trim()), Some((_, "")))
}

fn validate_kind(kind: &BlockKind) -> Result<(), String> {
    let check_jump = |target: &str| {
        if is_valid_jump_target(target) {
            Ok(())
        } else {
            Err(format!("jump 대상 라벨 이름이 올바르지 않습니다: '{target}'"))
        }
    };
    let check_call = |target: &str| {
        if is_valid_call_target(target) {
            Ok(())
        } else {
            Err(format!("call 대상 라벨 이름이 올바르지 않습니다: '{target}'"))
        }
    };
    match kind {
        BlockKind::Label { name } if !is_valid_label_name(name) => Err(format!(
            "라벨 이름으로 쓸 수 없습니다: '{name}' (공백과 특수 문자는 사용할 수 없습니다)"
        )),
        BlockKind::Jump { target } => check_jump(target),
        BlockKind::Call { target } => check_call(target),
        BlockKind::Menu { choices, .. } => {
            if choices.is_empty() {
                return Err("메뉴에는 선택지가 최소 1개 필요합니다. 메뉴를 없애려면 블록을 삭제하세요.".to_string());
            }
            for ch in choices {
                if let Some(t) = ch.jump_target.as_deref().filter(|t| !t.trim().is_empty()) {
                    check_jump(t)?;
                }
                if let Some(t) = ch.call_target.as_deref().filter(|t| !t.trim().is_empty()) {
                    check_call(t)?;
                }
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

pub fn format_block(kind: &BlockKind, indent: usize) -> String {
    let pad = " ".repeat(indent);
    match kind {
        BlockKind::DefineCharacter {
            var_name,
            display_name,
            color,
            image_tag,
        } => {
            let mut args = if display_name.is_empty() {
                "None".to_string()
            } else {
                format!("\"{}\"", escape_renpy_string(display_name))
            };
            if let Some(c) = color.as_deref().filter(|s| !s.trim().is_empty()) {
                args.push_str(&format!(", color=\"{}\"", escape_renpy_string(c.trim())));
            }
            if let Some(img) = image_tag.as_deref().filter(|s| !s.trim().is_empty()) {
                args.push_str(&format!(", image=\"{}\"", escape_renpy_string(img.trim())));
            }
            format!("{pad}define {var_name} = Character({args})")
        }
        BlockKind::DefineImage { tag, attrs, expr } => {
            if attrs.is_empty() {
                format!("{pad}image {tag} = {expr}")
            } else {
                format!("{pad}image {tag} {} = {expr}", attrs.join(" "))
            }
        }
        BlockKind::Label { name } => format!("{pad}label {}:", name.trim()),
        BlockKind::Scene {
            image_spec,
            transition,
        } => match transition.as_deref().filter(|s| !s.trim().is_empty()) {
            Some(t) => format!("{pad}scene {image_spec} with {}", t.trim()),
            None => format!("{pad}scene {image_spec}"),
        },
        BlockKind::Show {
            image_spec,
            position,
            transition,
        } => {
            let mut s = format!("{pad}show {image_spec}");
            if let Some(p) = position.as_deref().filter(|s| !s.trim().is_empty()) {
                s.push_str(&format!(" at {}", p.trim()));
            }
            if let Some(t) = transition.as_deref().filter(|s| !s.trim().is_empty()) {
                s.push_str(&format!(" with {}", t.trim()));
            }
            s
        }
        BlockKind::Hide { tag, transition } => match transition.as_deref().filter(|s| !s.trim().is_empty()) {
            Some(t) => format!("{pad}hide {tag} with {}", t.trim()),
            None => format!("{pad}hide {tag}"),
        },
        BlockKind::Transition { effect } => format!("{pad}with {}", effect.trim()),
        BlockKind::Audio {
            action,
            channel,
            file,
            fadein,
            fadeout,
            loop_audio,
        } => {
            if action == "stop" {
                let mut s = format!("{pad}stop {channel}");
                if let Some(fo) = fadeout.as_deref().filter(|v| !v.trim().is_empty()) {
                    s.push_str(&format!(" fadeout {}", fo.trim()));
                }
                s
            } else {
                let f = file.as_deref().unwrap_or("");
                let mut s = format!("{pad}{action} {channel} \"{}\"", escape_renpy_string(f));
                if let Some(fi) = fadein.as_deref().filter(|v| !v.trim().is_empty()) {
                    s.push_str(&format!(" fadein {}", fi.trim()));
                }
                if let Some(fo) = fadeout.as_deref().filter(|v| !v.trim().is_empty()) {
                    s.push_str(&format!(" fadeout {}", fo.trim()));
                }
                match loop_audio {
                    Some(true) => s.push_str(" loop"),
                    Some(false) => s.push_str(" noloop"),
                    None => {}
                }
                s
            }
        }
        BlockKind::Dialogue {
            speaker,
            attrs,
            text,
            transition,
        } => {
            let mut s = pad.clone();
            if let Some(sp) = speaker.as_deref().filter(|v| !v.trim().is_empty()) {
                s.push_str(sp.trim());
                if !attrs.is_empty() {
                    s.push(' ');
                    s.push_str(&attrs.join(" "));
                }
                s.push(' ');
            }
            s.push('"');
            s.push_str(&escape_renpy_string(text));
            s.push('"');
            if let Some(t) = transition.as_deref().filter(|v| !v.trim().is_empty()) {
                s.push_str(&format!(" with {}", t.trim()));
            }
            s
        }
        BlockKind::Menu {
            caption,
            caption_speaker,
            choices,
        } => {
            let mut out = vec![format!("{pad}menu:")];
            let child_pad = " ".repeat(indent + 4);
            let body_pad = " ".repeat(indent + 8);
            if let Some(c) = caption.as_deref().filter(|v| !v.trim().is_empty()) {
                if let Some(sp) = caption_speaker.as_deref().filter(|v| !v.trim().is_empty()) {
                    out.push(format!("{child_pad}{sp} \"{}\"", escape_renpy_string(c)));
                } else {
                    out.push(format!("{child_pad}\"{}\"", escape_renpy_string(c)));
                }
            }
            for ch in choices {
                let cond = ch
                    .condition
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .map(|c| format!(" if {}", c.trim()))
                    .unwrap_or_default();
                out.push(format!("{child_pad}\"{}\"{cond}:", escape_renpy_string(&ch.text)));
                let call_opt = ch.call_target.as_deref().map(str::trim).filter(|v| !v.is_empty());
                let jump_opt = ch.jump_target.as_deref().map(str::trim).filter(|v| !v.is_empty());
                if let Some(call_t) = call_opt {
                    out.push(format!("{body_pad}call {call_t}"));
                }
                if let Some(jump_t) = jump_opt {
                    out.push(format!("{body_pad}jump {jump_t}"));
                } else if call_opt.is_none() {
                    out.push(format!("{body_pad}pass"));
                }
            }
            out.join("\n")
        }
        BlockKind::Jump { target } => format!("{pad}jump {target}"),
        BlockKind::Call { target } => format!("{pad}call {target}"),
        BlockKind::Return => format!("{pad}return"),
        BlockKind::RawCode { summary } => format!("{pad}{summary}"),
    }
}

pub fn patch_block(source: &str, start_line: usize, end_line: usize, replacement: &str) -> Result<String, String> {
    let (lines, newline, ends_with_newline) = split_lines_preserve(source);
    if start_line == 0 || end_line < start_line || end_line > lines.len() {
        return Err(format!(
            "Invalid line range {start_line}..={end_line} for file with {} lines",
            lines.len()
        ));
    }
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    let repl_lines = split_patch_lines(replacement);
    owned.splice((start_line - 1)..end_line, repl_lines);
    Ok(join_lines(&owned, newline, ends_with_newline))
}

pub fn insert_lines_after(source: &str, after_line: usize, text: &str) -> String {
    let (lines, newline, ends_with_newline) = split_lines_preserve(source);
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    let pos = after_line.min(owned.len());
    let new_lines = split_patch_lines(text);
    owned.splice(pos..pos, new_lines);
    join_lines(&owned, newline, ends_with_newline || !owned.is_empty())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StatementKind {
    /// Plain statement that opens no block.
    None,
    Label,
    Story,
    Choice,
    Menu,
    /// python/screen/ATL-like block, where story statements are illegal.
    Other,
}

/// One logical statement: 0-based physical line range, joined across open quotes and brackets.
#[derive(Debug, Clone)]
struct StatementLine {
    start: usize,
    end: usize,
    indent: usize,
    code: String,
    kind: StatementKind,
    in_other: bool,
    /// Continues over a plain "..." quote, which is often just a quote still missing its end.
    loose_quote: bool,
    /// `start` of the enclosing statement.
    parent: Option<usize>,
}

fn scan_logical_line(lines: &[&str], start: usize) -> (usize, String, bool) {
    let mut quote: Option<String> = None;
    let mut depth = 0usize;
    let mut code = String::new();
    let mut loose_quote = false;
    for (li, line) in lines.iter().enumerate().skip(start) {
        let mut i = 0usize;
        let mut continued = false;
        while let Some(ch) = line[i..].chars().next() {
            if ch == '\\' {
                code.push(ch);
                i += 1;
                match line[i..].chars().next() {
                    Some(next) => {
                        code.push(next);
                        i += next.len_utf8();
                    }
                    None => continued = true,
                }
                continue;
            }
            if let Some(q) = &quote {
                if line[i..].starts_with(q.as_str()) {
                    code.push_str(q);
                    i += q.len();
                    quote = None;
                    continue;
                }
            } else if ch == '#' {
                break;
            } else if ch == '"' || ch == '\'' {
                let triple = ch.to_string().repeat(3);
                let q = if line[i..].starts_with(&triple) { triple } else { ch.to_string() };
                code.push_str(&q);
                i += q.len();
                quote = Some(q);
                continue;
            } else if matches!(ch, '(' | '[' | '{') {
                depth += 1;
            } else if matches!(ch, ')' | ']' | '}') {
                depth = depth.saturating_sub(1);
            }
            code.push(ch);
            i += ch.len_utf8();
        }
        if quote.is_none() && depth == 0 && !continued {
            return (li, code.trim().to_string(), loose_quote);
        }
        loose_quote |= quote.as_ref().is_some_and(|q| q.len() == 1);
        code.push(' ');
    }
    // Never closed: a line still being typed must not swallow the rest of the file.
    (start, strip_inline_comment(lines[start].trim()).trim().to_string(), false)
}

/// `word` at the start of `code`, not followed by another identifier character.
fn starts_with_word(code: &str, word: &str) -> bool {
    code.strip_prefix(word)
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_whitespace() || c == '(' || c == ':'))
}

fn is_if_or_elif(code: &str) -> bool {
    starts_with_word(code, "if") || starts_with_word(code, "elif")
}

fn is_else_branch(code: &str) -> bool {
    starts_with_word(code, "elif") || code.strip_prefix("else").is_some_and(|r| r.trim_start().starts_with(':'))
}

fn classify_statement(code: &str, parent_is_menu: bool, in_other: bool) -> StatementKind {
    let Some(head) = code.strip_suffix(':') else {
        return StatementKind::None;
    };
    if in_other {
        return StatementKind::Other;
    }
    if code.starts_with("label ") {
        return StatementKind::Label;
    }
    if parent_is_menu && code.starts_with(['"', '\'']) {
        return StatementKind::Choice;
    }
    if starts_with_word(code, "menu") {
        return StatementKind::Menu;
    }
    if is_if_or_elif(code) || starts_with_word(code, "while") || starts_with_word(code, "for") || head.trim() == "else" {
        return StatementKind::Story;
    }
    let words: Vec<&str> = head.split_whitespace().collect();
    match words.as_slice() {
        ["init"] => StatementKind::Story,
        ["init", level] if level.parse::<i64>().is_ok() => StatementKind::Story,
        ["translate", _, id] if *id != "strings" && *id != "python" => StatementKind::Story,
        _ => StatementKind::Other,
    }
}

fn scan_statements(lines: &[&str]) -> Vec<StatementLine> {
    let mut out: Vec<StatementLine> = Vec::new();
    let mut open: Vec<usize> = Vec::new();
    let mut i = 0usize;
    while i < lines.len() {
        let trimmed = lines[i].trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            i += 1;
            continue;
        }
        let (end, code, loose_quote) = scan_logical_line(lines, i);
        let indent = leading_spaces(lines[i]);
        while open.last().is_some_and(|&idx| out[idx].indent >= indent) {
            open.pop();
        }
        let parent = open.last().map(|&idx| &out[idx]);
        let in_other = parent.is_some_and(|p| p.in_other || p.kind == StatementKind::Other);
        let kind = classify_statement(&code, parent.is_some_and(|p| p.kind == StatementKind::Menu), in_other);
        let parent = parent.map(|p| p.start);
        open.push(out.len());
        out.push(StatementLine { start: i, end, indent, code, kind, in_other, loose_quote, parent });
        i = end + 1;
    }
    out
}

fn stmt_at(stmts: &[StatementLine], start: Option<usize>) -> Option<&StatementLine> {
    let start = start?;
    stmts.binary_search_by_key(&start, |s| s.start).ok().map(|idx| &stmts[idx])
}

/// Last physical line (0-based) of a statement including everything nested below it.
fn statement_block_end(stmts: &[StatementLine], idx: usize) -> usize {
    stmts[idx + 1..]
        .iter()
        .take_while(|s| s.indent > stmts[idx].indent)
        .last()
        .map_or(stmts[idx].end, |s| s.end)
}

/// Removing a statement takes its continuation lines and nested body along; labels leave their body in place.
fn expand_to_block(stmts: &[StatementLine], start: usize, end: usize) -> usize {
    let mut out = end;
    for (i, s) in stmts.iter().enumerate().filter(|(_, s)| s.start >= start && s.start <= end) {
        if !s.loose_quote {
            out = out.max(s.end);
        }
        if !matches!(s.kind, StatementKind::None | StatementKind::Label) {
            out = out.max(statement_block_end(stmts, i));
        }
    }
    out
}

/// Works out what taking `start..=end` (0-based) out leaves behind: extra body lines and a `pass` filler.
fn plan_removal(
    lines: &[&str],
    stmts: &[StatementLine],
    start: usize,
    end: usize,
) -> Result<(usize, Option<String>), String> {
    let remove_end = expand_to_block(stmts, start, end);
    let from = stmts.partition_point(|s| s.start < start);
    let to = stmts.partition_point(|s| s.start <= remove_end);
    let (before, removed) = (&stmts[..from], &stmts[from..to]);
    let Some(first) = removed.first() else {
        return Ok((remove_end, None));
    };
    let next = stmts.get(to);

    if let Some(next) = next.filter(|n| is_else_branch(&n.code) && removed.iter().any(|s| s.indent <= n.indent)) {
        let owner = before.iter().rev().find(|s| s.indent <= next.indent);
        if !owner.is_some_and(|o| o.indent == next.indent && is_if_or_elif(&o.code)) {
            return Err("뒤에 이어지는 elif/else가 짝을 잃으므로 이 블록만 삭제하거나 옮길 수 없습니다. elif/else부터 정리하세요.".to_string());
        }
    }
    if let Some(label) = next.and_then(|n| stmt_at(removed, n.parent)) {
        // Only a label leaves its body behind; an earlier label may adopt it.
        let owner = before.iter().rev().find(|s| s.indent <= label.indent);
        if !owner.is_some_and(|o| o.kind == StatementKind::Label) {
            return Err("이 라벨을 삭제하거나 옮기면 아래 문장이 라벨 밖에 남습니다. 문장부터 정리하세요.".to_string());
        }
    }
    if first.kind == StatementKind::Choice
        && !stmts.iter().any(|s| {
            s.kind == StatementKind::Choice
                && s.parent == first.parent
                && !(s.start >= start && s.start <= remove_end)
        })
    {
        return Err("메뉴에는 선택지가 최소 1개 필요합니다. 메뉴를 없애려면 메뉴 블록을 삭제하세요.".to_string());
    }
    let emptied = before.last().is_some_and(|prev| {
        !matches!(prev.kind, StatementKind::None | StatementKind::Menu)
            && first.indent > prev.indent
            && next.is_none_or(|n| n.indent <= prev.indent)
    });
    Ok((remove_end, emptied.then(|| format!("{}pass", leading_ws(lines[first.start])))))
}

/// A position inside a multi-line statement moves to its end. `pos` counts lines before the insert point.
fn after_whole_statement(stmts: &[StatementLine], pos: usize) -> usize {
    stmts
        .iter()
        .find(|s| s.start < pos && pos <= s.end)
        .map_or(pos, |s| s.end + 1)
}

/// Indent that keeps the script valid for a statement placed after line `pos`, closest to the one asked for.
/// `stmts` may omit the statement being moved.
fn resolve_target_indent(
    stmts: &[StatementLine],
    pos: usize,
    indent: usize,
    kind: StatementKind,
    in_other: bool,
) -> Result<usize, String> {
    let next_idx = stmts.partition_point(|s| s.start < pos);
    let prev = next_idx.checked_sub(1).map(|i| &stmts[i]);
    let next = stmts.get(next_idx);

    if kind == StatementKind::Label {
        // A label may split a label body, but not an if/menu/python block.
        if let Some(next) = next.filter(|n| n.indent > indent) {
            let in_block = stmt_at(stmts, next.parent).is_some_and(|p| p.kind != StatementKind::Label);
            if is_else_branch(&next.code) || in_block {
                return Err("라벨은 if·선택지 같은 블록 안에 넣을 수 없습니다. 블록 밖의 줄을 선택하세요.".to_string());
            }
        }
        return Ok(indent);
    }

    let is_legal = |parent: Option<&StatementLine>| {
        let parent_other = parent.is_some_and(|p| p.kind == StatementKind::Other || p.in_other);
        if in_other || parent_other {
            return in_other && parent_other;
        }
        parent.is_some_and(|p| p.kind == StatementKind::Menu) == (kind == StatementKind::Choice)
    };
    let mut candidates: Vec<usize> = Vec::new();
    if let Some(prev) = prev {
        let body_indent = next.map(|n| n.indent).filter(|&i| i > prev.indent);
        if prev.kind != StatementKind::None && is_legal(Some(prev)) {
            candidates.push(body_indent.unwrap_or(prev.indent + 4));
        }
        if prev.kind == StatementKind::None || (prev.kind == StatementKind::Label && body_indent.is_none()) {
            let floor = next
                .map_or(0, |n| n.indent + usize::from(is_else_branch(&n.code)))
                .min(prev.indent);
            let mut cur = Some(prev);
            while let Some(s) = cur.filter(|s| s.indent >= floor) {
                let parent = stmt_at(stmts, s.parent);
                if is_legal(parent) {
                    candidates.push(s.indent);
                }
                cur = parent;
            }
        }
    } else if is_legal(None) {
        candidates.push(0);
    }
    candidates
        .iter()
        .filter(|&&c| c <= indent)
        .max()
        .or(candidates.iter().min())
        .copied()
        .ok_or_else(|| {
            "이 위치에는 넣을 수 없습니다. 메뉴의 선택지 사이나 python·screen·애니메이션 블록 안이 아닌 줄을 선택하세요.".to_string()
        })
}

fn shift_indent(line: &str, from: usize, to: usize) -> String {
    if from == to || line.trim().is_empty() {
        return line.to_string();
    }
    let width = (leading_spaces(line) + to).saturating_sub(from);
    format!("{}{}", " ".repeat(width), line.trim_start())
}

/// End (0-based) of the row the block list shows at or after line `from`: menus and python/screen blocks are one row.
fn next_row_end(lines: &[&str], stmts: &[StatementLine], from: usize) -> Option<usize> {
    let row = (from..lines.len()).find(|&i| !lines[i].trim().is_empty())?;
    let Some(idx) = stmts.iter().position(|s| s.start == row) else {
        return Some(row);
    };
    let s = &stmts[idx];
    let grouped = s.kind == StatementKind::Menu
        || (s.kind == StatementKind::Other
            && ["python", "init", "screen", "transform", "style"]
                .iter()
                .any(|w| starts_with_word(&s.code, w)));
    Some(if grouped { statement_block_end(stmts, idx) } else { row })
}

pub fn delete_lines(source: &str, start_line: usize, end_line: usize) -> Result<String, String> {
    let (lines, newline, ends_with_newline) = split_lines_preserve(source);
    if start_line == 0 || end_line < start_line || end_line > lines.len() {
        return Err(format!(
            "Invalid delete range {start_line}..={end_line} for file with {} lines",
            lines.len()
        ));
    }
    let (remove_end, filler) = plan_removal(&lines, &scan_statements(&lines), start_line - 1, end_line - 1)?;
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    owned.splice((start_line - 1)..=remove_end, filler);
    Ok(join_lines(&owned, newline, ends_with_newline))
}

pub fn move_block(
    source: &str,
    src_start: usize,
    src_end: usize,
    target_after_line: usize,
) -> Result<String, String> {
    let (lines, newline, ends_with_newline) = split_lines_preserve(source);
    if src_start == 0 || src_end < src_start || src_end > lines.len() {
        return Err(format!("Invalid move source range {src_start}..={src_end}"));
    }
    let mut target = target_after_line.min(lines.len());
    if target + 1 >= src_start && target <= src_end {
        return Ok(source.to_string());
    }
    let stmts = scan_statements(&lines);
    let start = src_start - 1;
    let remove_end = expand_to_block(&stmts, start, src_end - 1);
    if target >= src_start && target <= remove_end + 1 {
        // One row down from a header is its own body: carry the whole block past the next row instead.
        match next_row_end(&lines, &stmts, remove_end + 1) {
            Some(after) if next_row_end(&lines, &stmts, src_end) == Some(target - 1) => target = after + 1,
            _ => return Ok(source.to_string()),
        }
    }
    let (moved, rest): (Vec<StatementLine>, Vec<StatementLine>) =
        stmts.iter().cloned().partition(|s| s.start >= start && s.start <= remove_end);
    if !moved.is_empty() {
        target = after_whole_statement(&rest, target);
    }
    let (mut from_indent, mut to_indent) = (0, 0);
    let mut filler = None;
    // Passing only comments or blank lines leaves the structure as it is.
    let crossed = rest
        .iter()
        .any(|s| (target <= s.start && s.start < start) || (remove_end < s.start && s.start < target));
    if let Some(first) = moved.first().filter(|_| crossed) {
        filler = plan_removal(&lines, &stmts, start, src_end - 1)?.1;
        if is_else_branch(&first.code) {
            return Err("elif/else는 짝이 되는 if와 떨어질 수 없어 따로 옮길 수 없습니다.".to_string());
        }
        from_indent = first.indent;
        to_indent = resolve_target_indent(&rest, target, first.indent, first.kind, first.in_other)?;
    }
    let block: Vec<String> = lines[start..=remove_end]
        .iter()
        .map(|l| shift_indent(l, from_indent, to_indent))
        .collect();
    let insert_pos = if target > remove_end {
        target - block.len() + usize::from(filler.is_some())
    } else {
        target
    };
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    owned.splice(start..=remove_end, filler);
    owned.splice(insert_pos..insert_pos, block);
    Ok(join_lines(&owned, newline, ends_with_newline))
}

fn leading_ws(line: &str) -> &str {
    let end = line
        .char_indices()
        .find(|(_, ch)| *ch != ' ' && *ch != '\t')
        .map(|(i, _)| i)
        .unwrap_or(line.len());
    &line[..end]
}

fn extract_trailing_comment(line: &str) -> &str {
    let bytes = line.as_bytes();
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        if b == b'"' || b == b'\'' {
            in_quote = Some(b);
        } else if b == b'#' {
            let mut ws_start = i;
            while ws_start > 0 && matches!(bytes[ws_start - 1], b' ' | b'\t') {
                ws_start -= 1;
            }
            return &line[ws_start..];
        }
        i += 1;
    }
    ""
}

fn find_matching_paren(s: &str, open_idx: usize) -> Option<usize> {
    let bytes = s.as_bytes();
    if bytes.get(open_idx) != Some(&b'(') {
        return None;
    }
    let mut depth = 0usize;
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut i = open_idx;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' | b'\'' => in_quote = Some(b),
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' => {
                depth = depth.saturating_sub(1);
                if depth == 0 && b == b')' {
                    return Some(i);
                }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

fn split_top_level_args(s: &str) -> Vec<&str> {
    let bytes = s.as_bytes();
    let mut args = Vec::new();
    let mut start = 0usize;
    let mut depth = 0usize;
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' | b'\'' => in_quote = Some(b),
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' => depth = depth.saturating_sub(1),
            b',' if depth == 0 => {
                args.push(&s[start..i]);
                start = i + 1;
            }
            _ => {}
        }
        i += 1;
    }
    args.push(&s[start..]);
    args
}

fn split_top_level_kwarg(arg: &str) -> Option<(&str, &str)> {
    let bytes = arg.as_bytes();
    let mut depth = 0usize;
    let mut in_quote: Option<u8> = None;
    let mut escaped = false;
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if escaped {
            escaped = false;
            i += 1;
            continue;
        }
        if let Some(q) = in_quote {
            if b == b'\\' {
                escaped = true;
            } else if b == q {
                in_quote = None;
            }
            i += 1;
            continue;
        }
        match b {
            b'"' | b'\'' => in_quote = Some(b),
            b'(' | b'[' | b'{' => depth += 1,
            b')' | b']' | b'}' => depth = depth.saturating_sub(1),
            b'=' if depth == 0 => {
                return Some((arg[..i].trim(), arg[i + 1..].trim()));
            }
            _ => {}
        }
        i += 1;
    }
    None
}

pub(crate) fn extract_call_target(rest: &str) -> Option<String> {
    let trimmed = rest.trim_start();
    if trimmed.is_empty()
        || trimmed.starts_with("screen ")
        || trimmed.starts_with("expression ")
    {
        return None;
    }
    let end = trimmed
        .find(['(', ' ', '\t'])
        .unwrap_or(trimmed.len());
    let target = trimmed[..end].trim();
    if target.is_empty() {
        None
    } else {
        Some(target.to_string())
    }
}

fn is_quoted_literal(val: &str) -> bool {
    let t = val.trim();
    parse_quoted_string(t).is_some_and(|(_, consumed)| consumed == t.len())
}

fn tokenize_renpy_code(code: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let chars: Vec<char> = code.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        let start = i;
        let mut depth = 0usize;
        let mut quote: Option<char> = None;
        let mut escaped = false;
        while i < chars.len() {
            let ch = chars[i];
            if escaped {
                escaped = false;
                i += 1;
                continue;
            }
            if let Some(q) = quote {
                if ch == '\\' {
                    escaped = true;
                } else if ch == q {
                    quote = None;
                }
                i += 1;
                continue;
            }
            if ch == '"' || ch == '\'' {
                quote = Some(ch);
                i += 1;
                continue;
            }
            if matches!(ch, '(' | '[' | '{') {
                depth += 1;
                i += 1;
                continue;
            }
            if matches!(ch, ')' | ']' | '}') {
                depth = depth.saturating_sub(1);
                i += 1;
                continue;
            }
            if ch.is_whitespace() && depth == 0 {
                break;
            }
            i += 1;
        }
        tokens.push(chars[start..i].iter().collect());
    }
    tokens
}

fn patch_call_line(orig_line: &str, new_target: &str) -> Option<String> {
    let trailing = extract_trailing_comment(orig_line);
    let code = &orig_line[..orig_line.len() - trailing.len()];
    let pad = leading_ws(code);
    let code_trimmed = code.trim();
    let rest = code_trimmed.strip_prefix("call ")?;
    let rest_trim = rest.trim_start();
    if rest_trim.is_empty()
        || rest_trim.starts_with("screen ")
        || rest_trim.starts_with("expression ")
    {
        return None;
    }
    let name_end = rest_trim
        .find(['(', ' ', '\t'])
        .unwrap_or(rest_trim.len());
    let mut suffix = &rest_trim[name_end..];
    let target_trim = new_target.trim();
    let is_screen = has_leading_word(target_trim, "screen");
    let is_expr = is_screen || has_leading_word(target_trim, "expression");
    if (target_trim.contains('(') || is_expr) && suffix.starts_with('(') {
        if let Some(close_idx) = find_matching_paren(suffix, 0) {
            suffix = &suffix[close_idx + 1..];
        }
    }
    // The new target brings its own `from` clause (or cannot have one).
    if is_screen || target_trim.contains(" from ") || target_trim.contains(")from ") {
        if let Some(idx) = rfind_outside_quotes(suffix, b"from ") {
            suffix = suffix[..idx].trim_end();
        }
    }
    Some(format!("{pad}call {target_trim}{suffix}{trailing}"))
}

fn patch_audio_line(orig_line: &str, kind: &BlockKind) -> Option<String> {
    let BlockKind::Audio {
        action,
        channel,
        file,
        fadein,
        fadeout,
        loop_audio,
    } = kind
    else {
        return None;
    };
    let trailing = extract_trailing_comment(orig_line);
    let code = &orig_line[..orig_line.len() - trailing.len()];
    let pad = leading_ws(code);
    let code_trimmed = code.trim();
    let tokens = tokenize_renpy_code(code_trimmed);
    if tokens.len() < 2 {
        return None;
    }
    let orig_action = tokens[0].as_str();
    let orig_channel = tokens[1].as_str();
    if !matches!(orig_action, "play" | "stop" | "queue")
        || !matches!(orig_channel, "music" | "sound" | "voice")
    {
        return None;
    }
    if (orig_action == "stop") != (action == "stop") {
        return None;
    }
    let mut out_tokens = vec![action.clone(), channel.clone()];
    let mut idx = 2usize;
    if action != "stop" {
        if tokens.len() < 3 || !is_quoted_literal(&tokens[2]) {
            return None;
        }
        let file_val = file.as_deref().unwrap_or("");
        out_tokens.push(quote_literal(file_val, &tokens[2]));
        idx = 3;
    }

    let fadein_norm = fadein.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let fadeout_norm = fadeout.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let mut fadein_seen = false;
    let mut fadeout_seen = false;
    let mut loop_seen = false;

    while idx < tokens.len() {
        let tok = tokens[idx].as_str();
        if tok == "fadein" && idx + 1 < tokens.len() {
            fadein_seen = true;
            if let Some(fi) = fadein_norm {
                out_tokens.push("fadein".to_string());
                out_tokens.push(fi.to_string());
            }
            idx += 2;
            continue;
        }
        if tok == "fadeout" && idx + 1 < tokens.len() {
            fadeout_seen = true;
            if let Some(fo) = fadeout_norm {
                out_tokens.push("fadeout".to_string());
                out_tokens.push(fo.to_string());
            }
            idx += 2;
            continue;
        }
        if tok == "loop" || tok == "noloop" {
            loop_seen = true;
            if let Some(la) = loop_audio {
                out_tokens.push(if *la { "loop" } else { "noloop" }.to_string());
            }
            idx += 1;
            continue;
        }
        out_tokens.push(tokens[idx].clone());
        idx += 1;
    }

    if !fadein_seen {
        if let Some(fi) = fadein_norm {
            out_tokens.push("fadein".to_string());
            out_tokens.push(fi.to_string());
        }
    }
    if !fadeout_seen {
        if let Some(fo) = fadeout_norm {
            out_tokens.push("fadeout".to_string());
            out_tokens.push(fo.to_string());
        }
    }
    if !loop_seen {
        if let Some(la) = loop_audio {
            out_tokens.push(if *la { "loop" } else { "noloop" }.to_string());
        }
    }

    Some(format!("{pad}{}{trailing}", out_tokens.join(" ")))
}

fn patch_choice_header_line(
    orig_header: &str,
    orig_cond: Option<&str>,
    new_text: &str,
    new_cond: Option<&str>,
) -> Option<String> {
    let h_pad = leading_ws(orig_header);
    let h_trailing = extract_trailing_comment(orig_header);
    let code = &orig_header[..orig_header.len() - h_trailing.len()];
    let code_trimmed = code.trim();
    let (_old_text, consumed) = parse_quoted_string(code_trimmed)?;
    let after_quote = &code_trimmed[consumed..];
    let orig_norm = orig_cond.map(str::trim).filter(|s| !s.is_empty());
    let new_norm = new_cond.map(str::trim).filter(|s| !s.is_empty());
    if new_norm == orig_norm {
        return Some(format!(
            "{h_pad}{}{after_quote}{h_trailing}",
            quote_literal(new_text, code_trimmed)
        ));
    }
    let trimmed_after = after_quote.trim_start();
    let ws_len = after_quote.len() - trimmed_after.len();
    let mut args_prefix = "";
    if trimmed_after.starts_with('(') {
        if let Some(close_idx) = find_matching_paren(trimmed_after, 0) {
            args_prefix = &after_quote[..ws_len + close_idx + 1];
        }
    }
    let cond_part = new_norm
        .map(|c| format!(" if {c}"))
        .unwrap_or_default();
    Some(format!(
        "{h_pad}{}{args_prefix}{cond_part}:{h_trailing}",
        quote_literal(new_text, code_trimmed)
    ))
}

fn patch_define_character_line(
    orig_line: &str,
    display_name: &str,
    color: Option<&str>,
    image_tag: Option<&str>,
) -> Option<String> {
    let trailing = extract_trailing_comment(orig_line);
    let code = &orig_line[..orig_line.len() - trailing.len()];
    let call_pos = code.find("Character(")?;
    let open_paren = call_pos + "Character".len();
    let close_paren = find_matching_paren(code, open_paren)?;
    if !code[close_paren + 1..].trim().is_empty() {
        return None;
    }
    let inner = &code[open_paren + 1..close_paren];
    let raw_args = split_top_level_args(inner);
    if raw_args.is_empty() {
        return None;
    }
    let first_trim = raw_args[0].trim();
    let had_tr_wrap = first_trim.starts_with("_(") && first_trim.ends_with(')');
    let mut out_args = Vec::new();
    let name_literal = if had_tr_wrap { first_trim[2..].trim_start() } else { first_trim };
    let old_name = parse_quoted_string(name_literal)
        .map(|(v, _)| v)
        .or_else(|| (first_trim == "None").then(String::new));
    if old_name.as_deref() == Some(display_name) {
        out_args.push(first_trim.to_string());
    } else if display_name.is_empty() {
        out_args.push("None".to_string());
    } else if had_tr_wrap {
        out_args.push(format!("_(\"{}\")", escape_renpy_string(display_name)));
    } else {
        out_args.push(format!("\"{}\"", escape_renpy_string(display_name)));
    }

    let color_norm = color.map(str::trim).filter(|s| !s.is_empty());
    let img_norm = image_tag.map(str::trim).filter(|s| !s.is_empty());
    let mut color_seen = false;
    let mut img_seen = false;

    for raw in &raw_args[1..] {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some((key, val)) = split_top_level_kwarg(trimmed) {
            if key == "color" {
                color_seen = true;
                if let Some(c) = color_norm {
                    out_args.push(format!("color={}", quote_literal(c, val)));
                } else if !is_quoted_literal(val) {
                    out_args.push(trimmed.to_string());
                }
                continue;
            }
            if key == "image" {
                img_seen = true;
                if let Some(img) = img_norm {
                    out_args.push(format!("image={}", quote_literal(img, val)));
                } else if !is_quoted_literal(val) {
                    out_args.push(trimmed.to_string());
                }
                continue;
            }
        }
        out_args.push(trimmed.to_string());
    }

    if !color_seen {
        if let Some(c) = color_norm {
            out_args.push(format!("color=\"{}\"", escape_renpy_string(c)));
        }
    }
    if !img_seen {
        if let Some(img) = img_norm {
            out_args.push(format!("image=\"{}\"", escape_renpy_string(img)));
        }
    }

    Some(format!(
        "{}Character({}){trailing}",
        &code[..call_pos],
        out_args.join(", ")
    ))
}

fn update_choice_directive(
    body: &mut Vec<String>,
    keyword: &str,
    orig_val: Option<&str>,
    new_val: Option<&str>,
    body_pad: &str,
) {
    let orig_norm = orig_val.map(str::trim).filter(|s| !s.is_empty());
    let new_norm = new_val.map(str::trim).filter(|s| !s.is_empty());
    if orig_norm == new_norm {
        return;
    }
    let prefix = format!("{keyword} ");
    let code_of = |line: &str| strip_inline_comment(line.trim()).trim().to_string();
    let stmt_indices: Vec<usize> = (0..body.len()).filter(|&i| !code_of(&body[i]).is_empty()).collect();
    // Statements nested deeper (if/else, menus) are not this choice's own jump or call.
    let direct: Vec<usize> = stmt_indices
        .iter()
        .copied()
        .filter(|&i| leading_spaces(&body[i]) == leading_spaces(&body[stmt_indices[0]]))
        .collect();
    let match_idx = direct.iter().copied().find(|&i| {
        let kt = code_of(&body[i]);
        kt.starts_with(&prefix)
            && !(keyword == "call" && (kt.starts_with("call screen ") || kt.starts_with("call expression ")))
    });
    let Some(target) = new_norm else {
        if let Some(idx) = match_idx {
            body.remove(idx);
        }
        return;
    };
    let replaced_line =
        |line: &str| format!("{}{keyword} {target}{}", leading_ws(line), extract_trailing_comment(line));
    if let Some(idx) = match_idx {
        let patched = if keyword == "call" { patch_call_line(&body[idx], target) } else { None };
        body[idx] = patched.unwrap_or_else(|| replaced_line(&body[idx]));
        return;
    }
    let (Some(&last_direct), Some(&last_stmt)) = (direct.last(), stmt_indices.last()) else {
        body.push(format!("{body_pad}{keyword} {target}"));
        return;
    };
    let last_code = code_of(&body[last_direct]);
    let ends_with_return = last_code == "return" || has_leading_word(&last_code, "return") || last_code.starts_with("return(");
    if (stmt_indices.len() == 1 && last_code == "pass") || (keyword == "jump" && ends_with_return) {
        body[last_direct] = replaced_line(&body[last_direct]);
        return;
    }
    // A call goes before the statement that leaves the choice; anything after it would never run.
    let insert_at = if ends_with_return || last_code.starts_with("jump ") { last_direct } else { last_stmt + 1 };
    let line = format!("{}{keyword} {target}", leading_ws(&body[direct[0]]));
    body.insert(insert_at, line);
}

fn patch_menu_block(
    orig_lines: &[&str],
    block_start_line: usize,
    indent: usize,
    kind: &BlockKind,
) -> Option<String> {
    let BlockKind::Menu { choices, .. } = kind else {
        return None;
    };
    if orig_lines.is_empty() {
        return None;
    }
    let header_no_comment = strip_inline_comment(orig_lines[0].trim()).trim();
    if header_no_comment != "menu:" && !(header_no_comment.starts_with("menu ") && header_no_comment.ends_with(':')) {
        return None;
    }
    let (orig_menu, _) = parse_menu_block(orig_lines, 0, indent);
    let BlockKind::Menu {
        choices: orig_choices,
        ..
    } = orig_menu.kind
    else {
        return None;
    };

    let choice_pad = orig_choices
        .first()
        .and_then(|c| orig_lines.get(c.start_line.saturating_sub(1)))
        .map(|l| leading_ws(l).to_string())
        .unwrap_or_else(|| " ".repeat(indent + 4));

    let body_pad = orig_choices
        .iter()
        .find_map(|c| {
            let start = c.start_line;
            let end = c.end_line.min(orig_lines.len());
            if start >= end {
                return None;
            }
            orig_lines[start..end].iter().find_map(|l| {
                let kt = strip_inline_comment(l.trim()).trim();
                if kt.is_empty() || kt.starts_with('#') {
                    None
                } else {
                    Some(leading_ws(l).to_string())
                }
            })
        })
        .unwrap_or_else(|| format!("{choice_pad}    "));

    let mut out: Vec<String> = Vec::new();
    let preamble_end = orig_choices
        .first()
        .map(|c| c.start_line.saturating_sub(1).min(orig_lines.len()))
        .unwrap_or(orig_lines.len());
    for line in &orig_lines[..preamble_end] {
        out.push((*line).to_string());
    }

    let orig_by_abs_start: Vec<(usize, usize, &MenuChoice)> = orig_choices
        .iter()
        .enumerate()
        .map(|(i, c)| (i, block_start_line + c.start_line - 1, c))
        .collect();

    for ch in choices {
        if ch.start_line > 0 {
            if let Some(&(orig_idx, _abs_start, orig)) = orig_by_abs_start
                .iter()
                .find(|&&(_, abs_start, _)| abs_start == ch.start_line)
            {
                let start_rel = orig.start_line - 1;
                let end_rel = orig.end_line - 1;
                let next_start_rel = orig_choices
                    .get(orig_idx + 1)
                    .map(|nc| nc.start_line - 1)
                    .unwrap_or(orig_lines.len());
                let orig_header = orig_lines[start_rel];
                if ch.text == orig.text && ch.condition == orig.condition {
                    out.push(orig_header.to_string());
                } else if let Some(patched) = patch_choice_header_line(
                    orig_header,
                    orig.condition.as_deref(),
                    &ch.text,
                    ch.condition.as_deref(),
                ) {
                    out.push(patched);
                } else {
                    let h_pad = leading_ws(orig_header);
                    let h_trailing = extract_trailing_comment(orig_header);
                    let cond = ch
                        .condition
                        .as_deref()
                        .filter(|v| !v.trim().is_empty())
                        .map(|c| format!(" if {}", c.trim()))
                        .unwrap_or_default();
                    out.push(format!(
                        "{h_pad}\"{}\"{cond}:{h_trailing}",
                        escape_renpy_string(&ch.text)
                    ));
                }

                let mut body: Vec<String> = orig_lines[(start_rel + 1)..=end_rel]
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect();
                update_choice_directive(
                    &mut body,
                    "call",
                    orig.call_target.as_deref(),
                    ch.call_target.as_deref(),
                    &body_pad,
                );
                update_choice_directive(
                    &mut body,
                    "jump",
                    orig.jump_target.as_deref(),
                    ch.jump_target.as_deref(),
                    &body_pad,
                );
                let has_stmt = body.iter().any(|l| {
                    let kt = strip_inline_comment(l.trim()).trim();
                    !kt.is_empty() && !kt.starts_with('#')
                });
                if !has_stmt {
                    body.push(format!("{body_pad}pass"));
                }
                out.extend(body);
                for blank in &orig_lines[(end_rel + 1)..next_start_rel] {
                    out.push((*blank).to_string());
                }
                continue;
            }
        }

        let cond = ch
            .condition
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .map(|c| format!(" if {}", c.trim()))
            .unwrap_or_default();
        out.push(format!(
            "{choice_pad}\"{}\"{cond}:",
            escape_renpy_string(&ch.text)
        ));
        let call_opt = ch.call_target.as_deref().map(str::trim).filter(|v| !v.is_empty());
        let jump_opt = ch.jump_target.as_deref().map(str::trim).filter(|v| !v.is_empty());
        if let Some(call_t) = call_opt {
            out.push(format!("{body_pad}call {call_t}"));
        }
        if let Some(jump_t) = jump_opt {
            out.push(format!("{body_pad}jump {jump_t}"));
        } else if call_opt.is_none() {
            out.push(format!("{body_pad}pass"));
        }
    }

    Some(out.join("\n"))
}

fn patch_replace_kind(
    orig_lines: &[&str],
    block_start_line: usize,
    indent: usize,
    kind: &BlockKind,
) -> String {
    if orig_lines.len() == 1 {
        let orig_line = orig_lines[0];
        let trailing = extract_trailing_comment(orig_line);
        let code = &orig_line[..orig_line.len() - trailing.len()];
        let pad = leading_ws(code);
        let code_trimmed = code.trim();
        match kind {
            BlockKind::Label { name } => {
                if let Some(rest) = code_trimmed.strip_prefix("label ") {
                    if code_trimmed.ends_with(':') {
                        let rest_trim = rest.trim_start();
                        let name_end = rest_trim
                            .find(['(', ' ', '\t', ':'])
                            .unwrap_or(rest_trim.len());
                        let suffix = if name.contains('(') { ":" } else { &rest_trim[name_end..] };
                        return format!("{pad}label {}{suffix}{trailing}", name.trim());
                    }
                }
            }
            BlockKind::DefineCharacter {
                display_name,
                color,
                image_tag,
                ..
            } => {
                if let Some(patched) = patch_define_character_line(
                    orig_line,
                    display_name,
                    color.as_deref(),
                    image_tag.as_deref(),
                ) {
                    return patched;
                }
            }
            BlockKind::Call { target } => {
                if let Some(patched) = patch_call_line(orig_line, target) {
                    return patched;
                }
            }
            BlockKind::Dialogue { speaker, attrs, text, transition } => {
                if let Some(BlockKind::Dialogue { text: old, .. }) = parse_dialogue(code_trimmed) {
                    if old == *text {
                        let literal = quote_literal(text, &code_trimmed[code_trimmed.find(['"', '\'']).unwrap_or(0)..]);
                        let empty = BlockKind::Dialogue {
                            speaker: speaker.clone(),
                            attrs: attrs.clone(),
                            text: String::new(),
                            transition: transition.clone(),
                        };
                        return format!("{}{trailing}", format_block(&empty, indent).replacen("\"\"", &literal, 1));
                    }
                }
            }
            BlockKind::Audio { .. } => {
                if let Some(patched) = patch_audio_line(orig_line, kind) {
                    return patched;
                }
            }
            _ => {}
        }
        let formatted = format_block(kind, indent);
        if !formatted.contains('\n') && !trailing.is_empty() {
            return format!("{formatted}{trailing}");
        }
        return formatted;
    }

    if matches!(kind, BlockKind::Menu { .. }) {
        if let Some(patched) = patch_menu_block(orig_lines, block_start_line, indent, kind) {
            return patched;
        }
    }

    format_block(kind, indent)
}

pub fn apply_edit_patch(source: &str, patch: &BlockEditPatch) -> Result<String, String> {
    match patch {
        BlockEditPatch::Replace {
            start_line,
            end_line,
            replacement,
        } => patch_block(source, *start_line, *end_line, replacement),
        BlockEditPatch::ReplaceKind {
            start_line,
            end_line,
            indent,
            kind,
        } => {
            validate_kind(kind)?;
            let (lines, _newline, _ewn) = split_lines_preserve(source);
            if *start_line == 0 || *end_line < *start_line || *end_line > lines.len() {
                return Err(format!(
                    "Invalid line range {start_line}..={end_line} for file with {} lines",
                    lines.len()
                ));
            }
            let formatted = patch_replace_kind(&lines[(*start_line - 1)..*end_line], *start_line, *indent, kind);
            patch_block(source, *start_line, *end_line, &formatted)
        }
        BlockEditPatch::InsertAfter { after_line, text } => Ok(insert_lines_after(source, *after_line, text)),
        BlockEditPatch::InsertKindAfter {
            after_line,
            indent,
            kind,
        } => {
            validate_kind(kind)?;
            let (lines, _newline, _ewn) = split_lines_preserve(source);
            let stmts = scan_statements(&lines);
            let pos = after_whole_statement(&stmts, (*after_line).min(lines.len()));
            let stmt_kind = if matches!(kind, BlockKind::Label { .. }) { StatementKind::Label } else { StatementKind::None };
            let target_indent = resolve_target_indent(&stmts, pos, *indent, stmt_kind, false)?;
            Ok(insert_lines_after(source, pos, &format_block(kind, target_indent)))
        }
        BlockEditPatch::Delete {
            start_line,
            end_line,
        } => delete_lines(source, *start_line, *end_line),
        BlockEditPatch::Move {
            src_start,
            src_end,
            target_after_line,
        } => move_block(source, *src_start, *src_end, *target_after_line),
    }
}

#[cfg(test)]
mod asset_audio_tests {
    use super::*;

    #[test]
    fn audio_regions_survive_native_block_editing() {
        for line in [
            r#"play music "<to 6 loop 1.25>audio/a b.ogg" loop"#,
            r#"play sound "<from 0.1 to 2>audio/test.wav" noloop"#,
        ] {
            let blocks = parse_script(line);
            assert!(matches!(blocks[0].kind, BlockKind::Audio { .. }));
            assert_eq!(format_block(&blocks[0].kind, 0), line);
        }
    }

    #[test]
    fn r3_preserves_call_args_choice_args_var_color_and_audio_clauses() {
        let src = [
            r#"define s = Character("실비", color=my_color, what_italic=True)"#,
            "label start:",
            r#"    play music "illurock.opus" volume 0.5 fadein 1.0 if_changed"#,
            "    call shop(1, 2) from _call_shop",
            "    menu:",
            r#"        "학교로 간다." (icon="school") if love > 0:"#,
            "            call talk(1) from _call_talk",
            "    return",
            "",
        ]
        .join("\n");
        let blocks = parse_script(&src);

        // R-3a: call with args and from clause
        let call_blk = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::Call { .. }))
            .unwrap();
        assert!(matches!(&call_blk.kind, BlockKind::Call { target } if target == "shop"));
        let call_out = apply_edit_patch(
            &src,
            &BlockEditPatch::ReplaceKind {
                start_line: call_blk.start_line,
                end_line: call_blk.end_line,
                indent: call_blk.indent,
                kind: BlockKind::Call {
                    target: "market".to_string(),
                },
            },
        )
        .unwrap();
        assert!(call_out.contains("    call market(1, 2) from _call_shop\n"));

        // R-3b: menu choice with parenthesized args and if condition (+ call inside body)
        let menu_blk = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::Menu { .. }))
            .unwrap();
        let BlockKind::Menu {
            caption,
            caption_speaker,
            choices,
        } = &menu_blk.kind
        else {
            panic!("expected menu");
        };
        assert_eq!(choices[0].condition.as_deref(), Some("love > 0"));
        assert_eq!(choices[0].call_target.as_deref(), Some("talk"));
        let mut edited_choices = choices.clone();
        edited_choices[0].text = "학교에 간다.".to_string();
        let menu_out = apply_edit_patch(
            &src,
            &BlockEditPatch::ReplaceKind {
                start_line: menu_blk.start_line,
                end_line: menu_blk.end_line,
                indent: menu_blk.indent,
                kind: BlockKind::Menu {
                    caption: caption.clone(),
                    caption_speaker: caption_speaker.clone(),
                    choices: edited_choices,
                },
            },
        )
        .unwrap();
        assert!(menu_out.contains(r#"        "학교에 간다." (icon="school") if love > 0:"#));

        let mut cond_choices = choices.clone();
        cond_choices[0].text = "학교에 간다.".to_string();
        cond_choices[0].condition = Some("love >= 2".to_string());
        cond_choices[0].call_target = Some("chat".to_string());
        let menu_cond_out = apply_edit_patch(
            &src,
            &BlockEditPatch::ReplaceKind {
                start_line: menu_blk.start_line,
                end_line: menu_blk.end_line,
                indent: menu_blk.indent,
                kind: BlockKind::Menu {
                    caption: caption.clone(),
                    caption_speaker: caption_speaker.clone(),
                    choices: cond_choices,
                },
            },
        )
        .unwrap();
        assert!(menu_cond_out.contains(r#"        "학교에 간다." (icon="school") if love >= 2:"#));
        assert!(menu_cond_out.contains("            call chat(1) from _call_talk\n"));

        // R-3c: Character variable color preserved when color is None
        let char_blk = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::DefineCharacter { .. }))
            .unwrap();
        let char_out = apply_edit_patch(
            &src,
            &BlockEditPatch::ReplaceKind {
                start_line: char_blk.start_line,
                end_line: char_blk.end_line,
                indent: char_blk.indent,
                kind: BlockKind::DefineCharacter {
                    var_name: "s".to_string(),
                    display_name: "실비아".to_string(),
                    color: None,
                    image_tag: None,
                },
            },
        )
        .unwrap();
        assert!(char_out.contains(r#"define s = Character("실비아", color=my_color, what_italic=True)"#));

        // R-3d: audio extra clauses (volume, if_changed) preserved while updating fadein
        let audio_blk = blocks
            .iter()
            .find(|b| matches!(b.kind, BlockKind::Audio { .. }))
            .unwrap();
        let mut next_audio = audio_blk.kind.clone();
        if let BlockKind::Audio { fadein, .. } = &mut next_audio {
            *fadein = Some("2.0".to_string());
        }
        let audio_out = apply_edit_patch(
            &src,
            &BlockEditPatch::ReplaceKind {
                start_line: audio_blk.start_line,
                end_line: audio_blk.end_line,
                indent: audio_blk.indent,
                kind: next_audio,
            },
        )
        .unwrap();
        assert!(audio_out.contains(r#"    play music "illurock.opus" volume 0.5 fadein 2.0 if_changed"#));

        // call expression stays RawCode
        let expr_blocks = parse_script("    call expression target_var from _call_expr\n");
        assert!(matches!(expr_blocks[0].kind, BlockKind::RawCode { .. }));
    }
}
