export const administrator = user => user.role === 'admin'
export const management = user => user.role !== 'staff'
export function must(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status })
}
