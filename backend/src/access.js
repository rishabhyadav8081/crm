export const administrator = user => user.role === 'admin'
export { management, accountsAccess, addsExpenses } from '../../shared/workspace.js'
export function must(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status, written: true })
}
