/**
 * The product's name and home address, in one place, so the site can move to
 * its own domain without hunting through the code.
 *
 * The sign-in, connector and checkout addresses are worked out from the
 * address the visitor is on, so they follow a move by themselves. Two things
 * live outside this repo and move by hand: the custom domain on the
 * Cloudflare Worker, and `--site` for supabase/oracle/setup-cabinetry-auth.sh
 * (the links in sign-in emails).
 */
export const SITE_NAME = 'Cabinetry';
export const SITE_URL = 'https://cabinetry.tallystickstudios.com';
export const CONNECTOR_URL = `${SITE_URL}/mcp`;
