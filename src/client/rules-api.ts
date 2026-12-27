/**
 * 规则模块路由的类型化客户端。
 *
 * 写法照抄 `mcp-api.ts`，原因和它一样：错误统一走 {@link ApiError}（调用方永远
 * 不需要自己看状态码），路径一律 document-relative（GUI 挂在 `<base href>` 下，
 * 根绝对路径会跳出子路径部署）。
 *
 * 正文只在 `ruleRead` 一条路由上出现：列表里带正文会让每开一次面板都把全部规则
 * 读进内存，而规则正文正是这个模块要省下来的上下文。
 *
 * @module dsh-plugin-manager/client/rules-api
 */

import { ROUTES } from '../shared/constants.js'
import type {
  RuleDeleteResult,
  RuleDetail,
  RuleSaveBody,
  RuleSaveResult,
  RulesPayload,
} from '../shared/rules-types.js'
import { ApiError } from './api.js'

/** 去掉前导斜杠，让请求相对页面的 base 解析。 */
const relative = (absolute: string): string => absolute.replace(/^\//, '')

/** 一次 JSON 请求，错误处理与技能、MCP 客户端保持一致。 */
async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(relative(path), {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  })

  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = undefined
  }

  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `HTTP ${response.status}`
    throw new ApiError(response.status, message)
  }
  return body
}

/** 有工作区时把它拼进查询串。 */
function withWorkspace(path: string, workspace: string | undefined): string {
  if (workspace === undefined || workspace === '') return path
  return `${path}?workspace=${encodeURIComponent(workspace)}`
}

/** 规则组件用到的客户端接口。 */
export interface RulesApi {
  /**
   * 列出某个工作区可见的全部规则（不含正文），按宿主加载顺序排列。
   *
   * 传 `session` 而不是 `workspace` 时，宿主按那个会话所在的目录解析：提及菜单
   * 属于某一个会话，而面板的工作区选择器可能停在另一个项目上。
   */
  list(workspace?: string, session?: string): Promise<RulesPayload>
  /** 读一条规则及其正文，唯一的正文来源。 */
  read(path: string, workspace?: string): Promise<RuleDetail>
  /** 新建（无 `path`）或改写（有 `path`）一条规则。 */
  save(body: RuleSaveBody): Promise<RuleSaveResult>
  /** 把一个规则文件移入同目录的 `.trash`。 */
  remove(path: string, workspace?: string): Promise<RuleDeleteResult>
  /** 翻转全局层：写规则文件的 `disabled: true` 并清除工作区覆盖。 */
  setGlobal(path: string, enabled: boolean, workspace?: string): Promise<unknown>
  /** 写或清除工作区覆盖。 */
  setOverride(path: string, override: 'enabled' | 'disabled' | 'default', workspace?: string): Promise<unknown>
}

/**
 * 构造规则路由客户端。
 *
 * @returns 类型化的路由客户端。
 */
export function createRulesApi(): RulesApi {
  return {
    async list(workspace, session) {
      const query = new URLSearchParams()
      if (workspace !== undefined && workspace !== '') query.set('workspace', workspace)
      if (session !== undefined && session !== '') query.set('session', session)
      const suffix = query.toString() === '' ? '' : `?${query.toString()}`
      return (await request(`${ROUTES.rules}${suffix}`)) as RulesPayload
    },

    async read(path, workspace) {
      const query = new URLSearchParams({ path })
      if (workspace !== undefined && workspace !== '') query.set('workspace', workspace)
      return (await request(`${ROUTES.ruleRead}?${query.toString()}`)) as RuleDetail
    },

    async save(body) {
      return (await request(ROUTES.ruleSave, {
        method: 'POST',
        body: JSON.stringify(body),
      })) as RuleSaveResult
    },

    async remove(path, workspace) {
      return (await request(ROUTES.ruleDelete, {
        method: 'POST',
        body: JSON.stringify({ path, workspace }),
      })) as RuleDeleteResult
    },

    async setGlobal(path, enabled, workspace) {
      return await request(ROUTES.ruleSetGlobal, {
        method: 'POST',
        body: JSON.stringify({ path, enabled, workspace }),
      })
    },

    async setOverride(path, override, workspace) {
      return await request(ROUTES.ruleSetOverride, {
        method: 'POST',
        body: JSON.stringify({ path, override, workspace }),
      })
    },
  }
}

/** 重新导出，组件就不必同时引入两种错误类型。 */
export { ApiError }
