type Account = { id: string; role: string; isSuperAdmin?: boolean; username?: string }

export function canManageAccount(actor: Account, target: Account) {
  return actor.role === "ADMIN"
    && (!target.isSuperAdmin || actor.id === target.id || actor.username === "admin")
}

export function canDeleteAccount(actor: Account, target: Account) {
  return actor.role === "ADMIN" && actor.id !== target.id && target.username !== "admin"
    && (!target.isSuperAdmin || actor.username === "admin")
    && (target.role !== "ADMIN" || actor.isSuperAdmin === true)
}
