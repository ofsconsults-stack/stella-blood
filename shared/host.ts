import type { SystemInfo } from '../contracts/skill.ts'
import type { AgentStore } from './agent/agents.ts'
import type { Done, Message, Reply, Step } from './agent/work.ts'
import type { ServerAddress } from './mcp/client.ts'

export interface Learned { memory: { id: number; text: string }; replaced: string | null }
export interface Begun { chat: number; turn: number; learned: Learned[]; messages: Message[] }
export interface ReplyEvent { kind: 'thought' | 'answer'; text: string }
export interface AddedServer { name: string; server: ServerAddress }

/** What an app gives to the parts that all apps share. */
export interface AppHost extends AgentStore {
  /** Phones can't start programs, so they only use MCP servers with an address. */
  platform: 'desktop' | 'mobile'
  /** Saves a question. Without a chat, it starts a new one. */
  begin(chatId: number | null, question: string): Promise<Begun>
  /** Writes one reply, which may call tools. */
  generate(messages: Message[], tools: object[], thinkLonger: boolean, onEvent: (event: ReplyEvent) => void): Promise<Reply>
  /** Saves the reply to a question. */
  finish(turn: number, reply: { thought: string; answer: string; steps: Step[]; done: Done }): Promise<void>
  stop(): Promise<void>
  /** Reaches only the addresses that skills have declared. */
  fetch(url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response>
  /** Null if there is none. */
  setting(scope: string, key: string): Promise<unknown>
  setSetting(scope: string, key: string, value: unknown): Promise<void>
  secret(key: string): Promise<string | null>
  setSecret(key: string, value: string | null): Promise<void>
  files(): Promise<{ path: string; size: number; changed: number }[]>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, bytes: Uint8Array): Promise<void>
  deleteFile(path: string): Promise<void>
  systemInfo(): Promise<SystemInfo>
  lanTcp(host: string, port: number, data: Uint8Array): Promise<Uint8Array>
  lanBroadcast(port: number, data: Uint8Array, ms: number): Promise<{ host: string; data: Uint8Array }[]>
  readPage(url: string): Promise<{ url: string; kind: string; text: string }>
  servers(): Promise<AddedServer[]>
  /** Asks the user in a window of the system. False if they said no. */
  addServer(name: string, server: ServerAddress, keys: Record<string, string>): Promise<boolean>
  removeServer(name: string): Promise<void>
  askServer(name: string, message: object): Promise<unknown>
}
