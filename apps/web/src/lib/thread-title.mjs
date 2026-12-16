export function threadPageTitle(threadTitle) {
  const full = `${threadTitle} - Techno Optimists`
  return full.length > 70 ? threadTitle : full
}
