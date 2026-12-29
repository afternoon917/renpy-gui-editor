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

/// Parses a double- or single-quoted string starting at `s[0]`, returning (unescaped, bytes_consumed).
pub(crate) fn parse_quoted_string(s: &str) -> Option<(String, usize)> {
    let mut chars = s.char_indices();
    let (_, quote) = chars.next()?;
    if quote != '"' && quote != '\'' {
        return None;
    }
    let mut out = String::new();
    let mut escaped = false;
    for (idx, ch) in chars {
        if escaped {
            match ch {
                'n' => out.push('\n'),
                't' => out.push('\t'),
                'r' => out.push('\r'),
                '"' => out.push('"'),
                '\'' => out.push('\''),
                '\\' => out.push('\\'),
                other => {
                    out.push('\\');
                    out.push(other);
                }
            }
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == quote {
            return Some((out, idx + ch.len_utf8()));
        } else {
            out.push(ch);
        }
    }
    None
}

pub fn escape_renpy_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            other => out.push(other),
        }
    }
    out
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
    let needle = format!("{key}=");
    let pos = args.find(&needle).or_else(|| args.find(&format!("{key} =")))?;
    let after = args[pos..].split_once('=')?.1.trim_start();
    parse_quoted_string(after).map(|(v, _)| v)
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
        if !rest.starts_with("screen ") {
            let target = rest.split_whitespace().next().unwrap_or("").trim();
            if !target.is_empty() {
                return BlockKind::Call {
                    target: target.to_string(),
                };
            }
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
                    let after = trimmed[consumed..].trim();
                    let condition = after
                        .strip_prefix("if ")
                        .map(|rest| rest.strip_suffix(':').unwrap_or(rest).trim().to_string());
                    let mut c_end = j;
                    let mut jump_target = None;
                    let mut call_target = None;
                    let mut k = j + 1;
                    while k <= end_idx {
                        let kt = strip_inline_comment(lines[k].trim()).trim();
                        if !kt.is_empty() && !kt.starts_with('#') {
                            if leading_spaces(lines[k]) <= ind {
                                break;
                            }
                            if let Some(t) = kt.strip_prefix("jump ") {
                                if jump_target.is_none() {
                                    jump_target = Some(t.trim().to_string());
                                }
                            } else if let Some(t) = kt.strip_prefix("call ") {
                                if !t.starts_with("screen ") && call_target.is_none() {
                                    call_target = t.split_whitespace().next().map(|s| s.to_string());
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
        BlockKind::Label { name } => format!("{pad}label {name}:"),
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

pub fn delete_lines(source: &str, start_line: usize, end_line: usize) -> Result<String, String> {
    let (lines, newline, ends_with_newline) = split_lines_preserve(source);
    if start_line == 0 || end_line < start_line || end_line > lines.len() {
        return Err(format!(
            "Invalid delete range {start_line}..={end_line} for file with {} lines",
            lines.len()
        ));
    }
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    owned.drain((start_line - 1)..end_line);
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
    if target_after_line >= src_start && target_after_line < src_end {
        return Ok(source.to_string());
    }
    let mut owned: Vec<String> = lines.iter().map(|s| (*s).to_string()).collect();
    let removed: Vec<String> = owned.drain((src_start - 1)..src_end).collect();
    let len_removed = removed.len();
    let insert_pos = if target_after_line >= src_end {
        target_after_line.saturating_sub(len_removed)
    } else {
        target_after_line
    }
    .min(owned.len());
    owned.splice(insert_pos..insert_pos, removed);
    Ok(join_lines(&owned, newline, ends_with_newline))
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
            let formatted = format_block(kind, *indent);
            patch_block(source, *start_line, *end_line, &formatted)
        }
        BlockEditPatch::InsertAfter { after_line, text } => Ok(insert_lines_after(source, *after_line, text)),
        BlockEditPatch::InsertKindAfter {
            after_line,
            indent,
            kind,
        } => {
            let formatted = format_block(kind, *indent);
            Ok(insert_lines_after(source, *after_line, &formatted))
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
}
