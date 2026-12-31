/**
 * What the Worker writes into the page when an app asks to connect
 * (src/server/oauth.ts), and the Connect page reads back
 * (src/components/ConnectPage.tsx).
 */
export interface ConnectRequest {
  handle: string;
  clientName: string;
  /** The app's own domain, when it proved one. */
  clientDomain?: string;
  /** Where access is sent. */
  redirectHost: string;
  /** Access goes to a program on this computer, which anyone could be running. */
  local: boolean;
}

export const CONNECT_DATA_ID = 'connect-request';
export const CONNECT_PATH = '/oauth/authorize';
