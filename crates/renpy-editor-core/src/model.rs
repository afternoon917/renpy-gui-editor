use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MenuChoice {
    pub text: String,
    pub condition: Option<String>,
    pub start_line: usize,
    pub end_line: usize,
    pub jump_target: Option<String>,
    pub call_target: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BlockKind {
    DefineCharacter {
        var_name: String,
        display_name: String,
        color: Option<String>,
        image_tag: Option<String>,
    },
    DefineImage {
        tag: String,
        attrs: Vec<String>,
        expr: String,
    },
    Label {
        name: String,
    },
    Scene {
        image_spec: String,
        transition: Option<String>,
    },
    Show {
        image_spec: String,
        position: Option<String>,
        transition: Option<String>,
    },
    Hide {
        tag: String,
        transition: Option<String>,
    },
    Transition {
        effect: String,
    },
    Audio {
        action: String,
        channel: String,
        file: Option<String>,
        fadein: Option<String>,
        fadeout: Option<String>,
        loop_audio: Option<bool>,
    },
    Dialogue {
        speaker: Option<String>,
        attrs: Vec<String>,
        text: String,
        transition: Option<String>,
    },
    Menu {
        caption: Option<String>,
        #[serde(default)]
        caption_speaker: Option<String>,
        choices: Vec<MenuChoice>,
    },
    Jump {
        target: String,
    },
    Call {
        target: String,
    },
    Return,
    RawCode {
        summary: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScriptBlock {
    pub start_line: usize,
    pub end_line: usize,
    pub indent: usize,
    pub raw_text: String,
    pub kind: BlockKind,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScriptDocument {
    pub rel_path: String,
    pub content: String,
    pub blocks: Vec<ScriptBlock>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LabelRef {
    pub name: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScriptSummary {
    pub rel_path: String,
    pub labels: Vec<LabelRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CharacterDef {
    pub var_name: String,
    pub display_name: String,
    pub color: Option<String>,
    pub image_tag: Option<String>,
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ImageAsset {
    pub rel_path: String,
    pub abs_path: String,
    pub spec: String,
    pub tag: String,
    pub attrs: Vec<String>,
    pub explicit_def: bool,
    #[serde(default)]
    pub is_gui: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AudioAsset {
    pub rel_path: String,
    pub abs_path: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProjectIndex {
    pub root_path: String,
    pub game_path: String,
    pub name: String,
    pub scripts: Vec<ScriptSummary>,
    pub images: Vec<ImageAsset>,
    pub audio: Vec<AudioAsset>,
    #[serde(default)]
    pub asset_folders: Vec<String>,
    pub characters: Vec<CharacterDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct StageCharacter {
    pub tag: String,
    pub spec: String,
    pub attrs: Vec<String>,
    pub position: String,
    pub image_path: Option<String>,
    pub image_rel_path: Option<String>,
    pub speaking: bool,
    #[serde(default)]
    pub source_line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MenuOptionState {
    pub text: String,
    pub condition: Option<String>,
    pub start_line: usize,
    pub jump_target: Option<String>,
    pub call_target: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct SceneState {
    pub cursor_line: usize,
    pub active_label: Option<String>,
    pub background_spec: Option<String>,
    pub background_path: Option<String>,
    pub background_rel_path: Option<String>,
    #[serde(default)]
    pub background_line: Option<usize>,
    pub characters: Vec<StageCharacter>,
    pub speaker_var: Option<String>,
    pub speaker_name: Option<String>,
    pub speaker_color: Option<String>,
    pub dialogue_text: Option<String>,
    pub transition: Option<String>,
    pub bgm_file: Option<String>,
    #[serde(default)]
    pub bgm_line: Option<usize>,
    pub last_sfx: Option<String>,
    pub active_menu_choices: Vec<MenuOptionState>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlowNode {
    pub id: String,
    pub label_name: String,
    pub file: String,
    pub line: usize,
    pub dialogue_count: usize,
    pub preview_text: String,
    pub has_menu: bool,
    pub is_entry: bool,
    pub missing: bool,
    #[serde(default)]
    pub is_ending: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlowEdge {
    pub id: String,
    pub source: String,
    pub target: String,
    pub kind: String,
    pub label: Option<String>,
    pub line: usize,
    pub broken: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GraphWarning {
    pub kind: String,
    pub message: String,
    pub file: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlowGraph {
    pub nodes: Vec<FlowNode>,
    pub edges: Vec<FlowEdge>,
    pub warnings: Vec<GraphWarning>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum BlockEditPatch {
    Replace {
        start_line: usize,
        end_line: usize,
        replacement: String,
    },
    ReplaceKind {
        start_line: usize,
        end_line: usize,
        indent: usize,
        kind: BlockKind,
    },
    InsertAfter {
        after_line: usize,
        text: String,
    },
    InsertKindAfter {
        after_line: usize,
        indent: usize,
        kind: BlockKind,
    },
    Delete {
        start_line: usize,
        end_line: usize,
    },
    Move {
        src_start: usize,
        src_end: usize,
        target_after_line: usize,
    },
}
