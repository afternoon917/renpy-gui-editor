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
  asset_folders?: string[];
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
  is_ending?: boolean;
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
  encoding_warning?: string | null;
  has_bom?: boolean;
  line_ending?: "lf" | "crlf";
  content_hash?: string | null;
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

export type ExportModalTab = "sdk" | "metadata" | "zip";

export interface NewProjectOptions {
  parent_dir: string;
  folder_name: string;
  game_title: string;
  build_name: string;
  version: string;
  language: "korean" | "english" | "japanese";
  resolution_width: number;
  resolution_height: number;
  theme_mode: "dark" | "light";
  accent_color: string;
  template: "starter" | "multichapter" | "blank";
  has_sound: boolean;
  has_music: boolean;
  has_voice: boolean;
  about_text: string;
  custom_font_path: string | null;
}

export interface ProjectBuildConfig {
  game_title: string;
  build_name: string;
  version: string;
  save_directory: string;
  about_text: string;
  has_sound: boolean;
  has_music: boolean;
  has_voice: boolean;
  archive_images: boolean;
  archive_audio: boolean;
  archive_scripts: boolean;
  resolution_width: number;
  resolution_height: number;
  has_options_rpy: boolean;
  has_gui_rpy: boolean;
  has_android_config: boolean;
  validation_warnings: string[];
}

export interface SdkExportCapabilities {
  sdk_root: string | null;
  cli_executable: string | null;
  can_distribute_desktop: boolean;
  has_web_support: boolean;
  has_android_support: boolean;
  summary: string;
}

export interface ExportGameRequest {
  project_root: string;
  destination_dir: string;
  sdk_path_override: string | null;
  packages: string[];
  build_web: boolean;
  build_android: boolean;
  android_bundle: boolean;
  run_lint_first: boolean;
  run_add_from: boolean;
  no_archive: boolean;
  no_update: boolean;
}

export interface ExportArtifactEntry {
  name: string;
  path: string;
  size_bytes: number;
}

export interface ExportDoneEvent {
  success: boolean;
  code: number | null;
  destination_dir: string;
  artifacts: ExportArtifactEntry[];
  message: string;
}

export interface ZipExportResult {
  output_path: string;
  file_count: number;
  size_bytes: number;
  /** 다운로드만 요청했고 실제 저장 여부는 확인하지 못함 (Android) */
  unverified?: boolean;
  /** 읽지 못해 ZIP에 넣지 못한 에셋 */
  skipped_files?: string[];
  /** ZIP에 포함된 서명 키·비밀번호 파일 */
  sensitive_files?: string[];
  /** ZIP에서 제외한 링크 */
  skipped_links?: string[];
  warnings?: string[];
}

export type GuiPatternKind =
  | "letter" | "tide" | "charcoal"
  | "none"
  | "glass"
  | "scanlines"
  | "dots"
  | "corner-frame"
  | "double-line";

export type GuiBorderStyle = "solid" | "dashed" | "double" | "none";

export type GuiSlotId =
  | "textbox"
  | "namebox"
  | "choice_idle"
  | "choice_hover"
  | "frame"
  | "notify"
  | "main_menu_overlay"
  | "game_menu_overlay"
  | "slot_idle"
  | "slot_hover";

export type GuiSlotSourceMode = "css" | "image" | "svg";

export interface GuiBackgroundSpec {
  mode: "solid" | "gradient";
  color: string;
  gradientEnd: string;
  gradientAngle: number;
  opacity: number;
}

export interface GuiShadowSpec {
  enabled: boolean;
  x: number;
  y: number;
  blur: number;
  color: string;
}

export interface GuiSlotOverride {
  mode: GuiSlotSourceMode;
  imageDataUrl?: string;
  imageFileName?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  svgCode?: string;
  borders?: [number, number, number, number];
}

export interface GuiButtonSurfaceSpec {
  background: GuiBackgroundSpec;
  borderWidth: number;
  borderStyle: GuiBorderStyle;
  borderColor: string;
  borderRadius: number;
  textColor: string;
  shadow: GuiShadowSpec;
  pattern: GuiPatternKind;
}

/** gui.rpy에서 읽은 값. auto는 읽은 직후의 시안이 만들던 값으로, 지금 만드는 값과 같으면 사용자가 바꾸지 않은 것입니다. */
export interface GuiSourceDefine {
  rhs: string;
  auto: string;
}

export interface GuiThemeSpec {
  /** 프로젝트의 gui.rpy에서 읽은 시안에만 있습니다 (프리셋·테마 파일에는 없음). */
  sourceDefines?: Record<string, GuiSourceDefine>;
  version: 1;
  name: string;
  presetId: string;
  resolution: { width: number; height: number };
  palette: {
    accent: string;
    hover: string;
    idle: string;
    idleSmall: string;
    selected: string;
    insensitive: string;
    muted: string;
    hoverMuted: string;
    text: string;
    interfaceText: string;
    mainMenuText: string;
  };
  typography: {
    textFont: string;
    nameFont: string;
    interfaceFont: string;
    textSize: number;
    nameSize: number;
    interfaceSize: number;
    labelSize: number;
    notifySize: number;
    titleSize: number;
    lineHeight: number;
    textShadow: GuiShadowSpec;
  };
  textbox: {
    height: number;
    yalign: number;
    marginX: number;
    marginBottom: number;
    paddingTop: number;
    paddingRight: number;
    paddingBottom: number;
    paddingLeft: number;
    background: GuiBackgroundSpec;
    borderWidth: number;
    borderStyle: GuiBorderStyle;
    borderColor: string;
    borderRadius: number;
    shadow: GuiShadowSpec;
    pattern: GuiPatternKind;
    textAlign: "left" | "center" | "right";
  };
  namebox: {
    xOffset: number;
    yOffset: number;
    xalign: 0 | 0.5 | 1;
    paddingX: number;
    paddingY: number;
    background: GuiBackgroundSpec;
    borderWidth: number;
    borderStyle: GuiBorderStyle;
    borderColor: string;
    borderRadius: number;
    shadow: GuiShadowSpec;
    color: string;
    pattern: GuiPatternKind;
  };
  choice: {
    x?: number;
    y?: number;
    width: number;
    spacing: number;
    paddingX: number;
    paddingY: number;
    textAlign: "left" | "center" | "right";
    idle: GuiButtonSurfaceSpec;
    hover: GuiButtonSurfaceSpec;
  };
  quickMenu: {
    fontSize: number;
    idleColor: string;
    hoverColor: string;
    selectedColor: string;
    idleBg: string;
    hoverBg: string;
    borderRadius: number;
  };
  overlays: {
    mainMenu: GuiBackgroundSpec;
    gameMenu: GuiBackgroundSpec;
    confirmColor: string;
    navigationXpos: number;
    navigationSpacing: number;
  };
  frame: {
    background: GuiBackgroundSpec;
    borderWidth: number;
    borderStyle: GuiBorderStyle;
    borderColor: string;
    borderRadius: number;
    padding: number;
    shadow: GuiShadowSpec;
    pattern: GuiPatternKind;
  };
  notify: {
    x?: number;
    y?: number;
    background: GuiBackgroundSpec;
    borderWidth: number;
    borderColor: string;
    borderRadius: number;
    textColor: string;
  };
  slotOverrides: Partial<Record<GuiSlotId, GuiSlotOverride>>;
}

export interface CssDiagnostic {
  severity: "warning" | "info";
  line: number;
  property?: string;
  message: string;
}

export interface GeneratedGuiAsset {
  relPath: string;
  slotId?: GuiSlotId;
  label: string;
  width: number;
  height: number;
  dataUrl: string;
  base64: string;
  sizeBytes: number;
  borders?: [number, number, number, number];
}

export interface GuiDefineEntry {
  key: string;
  rhs: string;
}

export interface GuiPngAssetPayload {
  rel_path: string;
  base64_png: string;
}

export interface GuiDesignLoadResult {
  project_root: string;
  gui_rpy_content: string;
  saved_design_json: string | null;
  fonts: string[];
  has_backup: boolean;
  resolution_width: number;
  resolution_height: number;
}

export interface ApplyGuiDesignRequest {
  design_json: string;
  gui_rpy_defines: GuiDefineEntry[];
  patch_gui_rpy: boolean;
  styles_rpy_content: string | null;
  write_styles_rpy: boolean;
  png_assets: GuiPngAssetPayload[];
  write_png_assets: boolean;
}

export interface ApplyGuiDesignResult {
  backup_created: boolean;
  updated_files: string[];
  png_count: number;
  warnings: string[];
}

export interface RuntimeCapabilities {
  platform: string;
  is_mobile: boolean;
  can_run_renpy: boolean;
  can_pick_directory: boolean;
  can_open_explorer: boolean;
  projects_dir: string | null;
}

export interface ManagedProjectInfo {
  name: string;
  folder_name: string;
  root_path: string;
  script_count: number;
  image_count: number;
  audio_count: number;
  updated_epoch: number;
}

export interface ZipBase64ExportResult {
  file_name: string;
  file_count: number;
  size_bytes: number;
  base64_zip: string;
  sensitive_files?: string[];
  skipped_links?: string[];
  warnings?: string[];
}
