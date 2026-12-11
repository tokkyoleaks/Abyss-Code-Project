// Types shared by the Electron main process and the React interface.

export type Language = 'es' | 'en'
export type LogoId = 1 | 2 | 3 | 4
export type Effort = 'off' | 'low' | 'high' | 'max'
/** ask: confirm edits and commands. auto-edit: edits run alone, commands ask. full: everything runs. */
export type AccessMode = 'ask' | 'auto-edit' | 'full'
export type ChatMode = 'chat' | 'build-plugin'

/** A SKILL.md the user added in Settings. The file stays where they picked it. */
export interface SkillEntry {
  id: string
  name: string
  file: string
  enabled: boolean
}

/** llama-server flags chosen by "Optimize for your PC". */
export interface LocalTune {
  ctx: number
  batch: number
  cacheType: 'q4_0' | 'q8_0'
  /** Hardware the tune was measured on, for the settings screen. */
  summary: string
}

export interface Settings {
  language: Language
  logo: LogoId
  model: string
  effort: Effort
  access: AccessMode
  workspace: string | null
  plugins: Record<string, boolean>
  /** Folder with catalog.json. Null uses the built-in library path. */
  libraryPath: string | null
  skills: SkillEntry[]
  localTune: LocalTune | null
}

export interface SettingsView extends Settings {
  /** Whether an AbyssCode API key is stored. The key itself never reaches the interface. */
  connected: boolean
  /** Last four characters of the stored key, for display. */
  keyHint: string | null
  /** Messages can be sent: a key is stored or the selected model runs on this PC. */
  ready: boolean
  defaultWorkspace: string
}

/** The interface translates each model's description from its id. */
export interface ModelInfo {
  id: string
  label: string
  vision: boolean
}

// ── Messages API (DeepSeek Anthropic-compatible wire format) ────────────────

export interface TextBlock { type: 'text'; text: string }
export interface ThinkingBlock { type: 'thinking'; thinking: string; signature?: string }
export interface ImageBlock { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
export interface ToolUseBlock { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
export interface ToolResultBlock {
  type: 'tool_result'
  tool_use_id: string
  content: (TextBlock | ImageBlock)[]
  is_error?: boolean
}
export type ContentBlock = TextBlock | ThinkingBlock | ImageBlock | ToolUseBlock | ToolResultBlock

export interface AttachmentMeta { name: string; kind: 'text' | 'image'; size: number }

export type UserMessageKind = 'normal' | 'quick' | 'autoprompt' | 'verifier'

export interface StoredMessage {
  role: 'user' | 'assistant'
  content: ContentBlock[]
  /** Interface-only data; stripped before the request is sent. */
  meta?: {
    kind?: UserMessageKind
    label?: string
    attachments?: AttachmentMeta[]
    stopped?: boolean
    model?: string
  }
}

export interface ToolRunMeta {
  status: 'ok' | 'error' | 'denied' | 'cancelled'
  durationMs: number
}

export interface VerifierStep { tool: string; summary: string }

/** Interface-only events stored with the chat, shown after a message index. */
export type ChatNotice =
  | { type: 'verifier'; afterIndex: number; name: string; verdict: 'ok' | 'fix' | 'error'; report: string; steps: VerifierStep[] }
  | { type: 'error'; afterIndex: number; message: string }

export interface Chat {
  id: string
  title: string
  mode: ChatMode
  createdAt: number
  updatedAt: number
  workspace: string
  messages: StoredMessage[]
  toolMeta: Record<string, ToolRunMeta>
  notices: ChatNotice[]
}

export interface ChatSummary {
  id: string
  title: string
  mode: ChatMode
  updatedAt: number
}

// ── Sending ─────────────────────────────────────────────────────────────────

export interface OutgoingAttachment {
  name: string
  kind: 'text' | 'image'
  /** Text content, or base64 image data. */
  data: string
  mediaType?: string
  size: number
}

export interface SendInput {
  text: string
  attachments: OutgoingAttachment[]
  kind?: UserMessageKind
  label?: string
}

export type ApprovalDecision = 'allow' | 'allow-chat' | 'deny'

// ── Agent events (main → interface) ─────────────────────────────────────────

export type AgentEvent =
  | { type: 'busy'; chatId: string; busy: boolean }
  | { type: 'message'; chatId: string; index: number; message: StoredMessage }
  | { type: 'stream-start'; chatId: string }
  | { type: 'stream-block'; chatId: string; index: number; block: ContentBlock }
  | { type: 'stream-delta'; chatId: string; index: number; text: string }
  | { type: 'stream-end'; chatId: string }
  | { type: 'tool-start'; chatId: string; toolUseId: string }
  | { type: 'tool-output'; chatId: string; toolUseId: string; chunk: string }
  | { type: 'tool-end'; chatId: string; toolUseId: string; meta: ToolRunMeta }
  | { type: 'approval'; chatId: string; requestId: string; toolUseId: string; name: string; input: Record<string, unknown>; reason: string }
  | { type: 'approval-done'; chatId: string; requestId: string }
  | { type: 'verifier'; chatId: string; status: 'running'; name: string; steps: VerifierStep[] }
  | { type: 'notice'; chatId: string; notice: ChatNotice }
  | { type: 'title'; chatId: string; title: string }

// ── Plugins ─────────────────────────────────────────────────────────────────

export interface PluginCommand { name: string; description: string; prompt: string }

export interface PluginInfo {
  id: string
  name: string
  version: string
  author: string
  description: string
  type: 'behavior' | 'subagent'
  commands: PluginCommand[]
  builtin: boolean
  enabled: boolean
}

export interface BrowserState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
}

export interface PluginInstallResult {
  ok: boolean
  plugin?: PluginInfo
  error?: string
}
