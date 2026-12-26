export interface MenuChoice {
  text: string;
  condition: string | null;
  start_line: number;
  end_line: number;
  jump_target: string | null;
  call_target: string | null;
}

export type BlockKind =
  | {
      type: "define_character";
      var_name: string;
      display_name: string;
      color: string | null;
      image_tag: string | null;
    }
  | {
      type: "define_image";
      tag: string;
      attrs: string[];
      expr: string;
    }
  | {
      type: "label";
      name: string;
    }
  | {
      type: "scene";
      image_spec: string;
      transition: string | null;
    }
  | {
      type: "show";
      image_spec: string;
      position: string | null;
      transition: string | null;
    }
  | {
      type: "hide";
      tag: string;
      transition: string | null;
    }
  | {
      type: "transition";
      effect: string;
    }
  | {
      type: "audio";
      action: string;
      channel: string;
      file: string | null;
      fadein: string | null;
      fadeout: string | null;
      loop_audio: boolean | null;
    }
  | {
      type: "dialogue";
      speaker: string | null;
      attrs: string[];
      text: string;
      transition: string | null;
    }
  | {
      type: "menu";
      caption: string | null;
      caption_speaker?: string | null;
      choices: MenuChoice[];
    }
  | {
      type: "jump";
      target: string;
    }
  | {
      type: "call";
      target: string;
    }
  | {
      type: "return";
    }
  | {
      type: "raw_code";
      summary: string;
    };

export interface ScriptBlock {
  start_line: number;
  end_line: number;
  indent: number;
  raw_text: string;
  kind: BlockKind;
}

export interface LabelRef {
  name: string;
  line: number;
}

export interface ScriptSummary {
  rel_path: string;
  labels: LabelRef[];
}

export interface CharacterDef {
  var_name: string;
  display_name: string;
  color: string | null;
  image_tag: string | null;
  file: string;
  line: number;
}

export interface ImageAsset {
  rel_path: string;
  abs_path: string;
  spec: string;
  tag: string;
  attrs: string[];
  explicit_def: boolean;
  is_gui: boolean;
}

export interface AudioAsset {
  rel_path: string;
  abs_path: string;
  name: string;
}

export interface ProjectIndex {
  root_path: string;
  game_path: string;
  name: string;
  scripts: ScriptSummary[];
  images: ImageAsset[];
  audio: AudioAsset[];
  characters: CharacterDef[];
}

export interface StageCharacter {
  tag: string;
  spec: string;
  attrs: string[];
  position: string;
  image_path: string | null;
  image_rel_path: string | null;
  speaking: boolean;
  source_line: number;
}

export interface MenuOptionState {
  text: string;
  condition: string | null;
  start_line: number;
  jump_target: string | null;
  call_target: string | null;
}

export interface SceneState {
  cursor_line: number;
  active_label: string | null;
  background_spec: string | null;
  background_path: string | null;
  background_rel_path: string | null;
  background_line: number | null;
  characters: StageCharacter[];
  speaker_var: string | null;
  speaker_name: string | null;
  speaker_color: string | null;
  dialogue_text: string | null;
  transition: string | null;
  bgm_file: string | null;
  bgm_line: number | null;
  last_sfx: string | null;
  active_menu_choices: MenuOptionState[];
}

export interface FlowNode {
  id: string;
  label_name: string;
  file: string;
  line: number;
  dialogue_count: number;
  preview_text: string;
  has_menu: boolean;
  is_entry: boolean;
  missing: boolean;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  label: string | null;
  line: number;
  broken: boolean;
}

export interface GraphWarning {
  kind: string;
  message: string;
  file: string;
  line: number;
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
  warnings: GraphWarning[];
}

export type BlockEditPatch =
  | { op: "replace"; start_line: number; end_line: number; replacement: string }
  | { op: "replace_kind"; start_line: number; end_line: number; indent: number; kind: BlockKind }
  | { op: "insert_after"; after_line: number; text: string }
  | { op: "insert_kind_after"; after_line: number; indent: number; kind: BlockKind }
  | { op: "delete"; start_line: number; end_line: number }
  | { op: "move"; src_start: number; src_end: number; target_after_line: number };

export interface ScriptFilePayload {
  rel_path: string;
  content: string;
  blocks: ScriptBlock[];
}

export interface EditorSettings {
  engine_mode: "rust_loader" | "sdk_exe";
  rust_loader_dir: string;
  python_exe: string;
  sdk_exe_path: string;
  rust_accel_enabled: boolean;
  rpyc_prefetch_enabled: boolean;
}

export interface LogEntry {
  id: number;
  stream: "stdout" | "stderr" | "system";
  line: string;
}
