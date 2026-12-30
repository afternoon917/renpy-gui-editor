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
                                if call_target.is_none() {
                                    call_target = extract_call_target(t);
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

fn extract_call_target(rest: &str) -> Option<String> {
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
    (t.starts_with('"') && t.ends_with('"') && t.len() >= 2)
        || (t.starts_with('\'') && t.ends_with('\'') && t.len() >= 2)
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
    if target_trim.contains('(') && suffix.starts_with('(') {
        if let Some(close_idx) = find_matching_paren(suffix, 0) {
            suffix = &suffix[close_idx + 1..];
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
        out_tokens.push(format!("\"{}\"", escape_renpy_string(file_val)));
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
            "{h_pad}\"{}\"{after_quote}{h_trailing}",
            escape_renpy_string(new_text)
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
        "{h_pad}\"{}\"{args_prefix}{cond_part}:{h_trailing}",
        escape_renpy_string(new_text)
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
    if display_name.is_empty() {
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
                    out_args.push(format!("color=\"{}\"", escape_renpy_string(c)));
                } else if !is_quoted_literal(val) {
                    out_args.push(trimmed.to_string());
                }
                continue;
            }
            if key == "image" {
                img_seen = true;
                if let Some(img) = img_norm {
                    out_args.push(format!("image=\"{}\"", escape_renpy_string(img)));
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
    let match_idx = body.iter().position(|line| {
        let kt = strip_inline_comment(line.trim()).trim();
        if !kt.starts_with(&prefix) {
            return false;
        }
        if keyword == "call" && (kt.starts_with("call screen ") || kt.starts_with("call expression ")) {
            return false;
        }
        true
    });

    if let Some(idx) = match_idx {
        if let Some(target) = new_norm {
            if keyword == "call" {
                if let Some(patched) = patch_call_line(&body[idx], target) {
                    body[idx] = patched;
                    return;
                }
            }
            let line_pad = leading_ws(&body[idx]).to_string();
            let line_trailing = extract_trailing_comment(&body[idx]).to_string();
            body[idx] = format!("{line_pad}{keyword} {target}{line_trailing}");
        } else {
            body.remove(idx);
        }
    } else if let Some(target) = new_norm {
        let stmt_indices: Vec<usize> = body
            .iter()
            .enumerate()
            .filter_map(|(i, line)| {
                let kt = strip_inline_comment(line.trim()).trim();
                if kt.is_empty() || kt.starts_with('#') {
                    None
                } else {
                    Some(i)
                }
            })
            .collect();
        if stmt_indices.len() == 1 {
            let only_idx = stmt_indices[0];
            if strip_inline_comment(body[only_idx].trim()).trim() == "pass" {
                let line_pad = leading_ws(&body[only_idx]).to_string();
                let line_trailing = extract_trailing_comment(&body[only_idx]).to_string();
                body[only_idx] = format!("{line_pad}{keyword} {target}{line_trailing}");
                return;
            }
        }
        if let Some(&last_stmt_idx) = stmt_indices.last() {
            let insert_pad = leading_ws(&body[last_stmt_idx]).to_string();
            body.insert(last_stmt_idx + 1, format!("{insert_pad}{keyword} {target}"));
        } else {
            body.push(format!("{body_pad}{keyword} {target}"));
        }
    }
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
                        let suffix = &rest_trim[name_end..];
                        return format!("{pad}label {name}{suffix}{trailing}");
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
