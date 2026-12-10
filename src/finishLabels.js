export function woodFinishLabel(name = '') {
  const key = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return /^(?:H3331\s+)?chene\s+nebraska\s+naturel(?:\s+ST10)?$/i.test(key) ? 'Bois' : name;
}
