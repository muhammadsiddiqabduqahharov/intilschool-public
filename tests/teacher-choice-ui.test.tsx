import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"
import { OperationsPage } from "../src/pages/operations-page"

const auth = vi.hoisted(() => ({ user: { id: 'test-user', role: 'ADMIN' } }))
vi.mock("@/auth/auth-context", () => ({ useAuth: () => auth }))
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { teachers: [], students: [], choices: [] }, isError: false, isLoading: false, isFetching: false }),
  useMutation: () => ({ isPending: false, mutate: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
describe("Teacher's Choice entry form", () => {
  it.each(['ADMIN', 'COORDINATOR', 'TEACHER'])("renders the requested form for %s", role => {
    auth.user.role = role
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/operations?tab=choice'] }, createElement(OperationsPage)))
    expect(html).toContain('Teacher’s Choice')
    expect(html).toContain('type="month"')
    expect(html).toContain('O‘quvchi')
    expect(html.includes('>Ustoz</span>')).toBe(role === 'ADMIN' || role === 'COORDINATOR')
  })
})
