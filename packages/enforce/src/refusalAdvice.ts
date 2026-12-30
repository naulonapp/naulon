/** What to do about a gate that refused a lookup, in one sentence. A 401 and a 403 are different
 *  repairs: one is a key the gate does not know, the other a key for some other site, which is also
 *  what an address this server got wrong looks like. */
export function refusalAdvice(status: number, host: string): string {
  if (status === 401) return `The gate does not accept this key for ${host}: it was revoked, mistyped, or made for another site. Connect the site again, or set a new key.`;
  if (status === 403) {
    return `The key is valid but not for ${host}. If that is not the site's public address, set \`site\` (or NAULON_SITE) to it; otherwise connect this site.`;
  }
  return "Check the key and that this server can reach the gate.";
}
