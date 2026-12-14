// Credential path codes follow the SDK User-Agent contract. Sources: p caller
// parameters, e environment variables, j JVM system properties, s SDK profile,
// c CLI profile, i instance metadata, o OIDC file, k RSA private key file,
// h HTTP credentials URI, x external process, m mixed materials, u unknown.
// Actions: f instance role, w OIDC exchange, r AssumeRole, l CloudSSO, v OAuth,
// q RSA session key, g opaque upstream. Types: a AK/SK, t STS, b Bearer,
// d ID token, oi OIDC identity token, y RSA key pair, z unknown.

export const CREDENTIAL_PATH_SOURCE_PARAMS = 'p';
export const CREDENTIAL_PATH_SOURCE_ENV = 'e';
export const CREDENTIAL_PATH_SOURCE_SYSTEM = 'j';
export const CREDENTIAL_PATH_SOURCE_SDK = 's';
export const CREDENTIAL_PATH_SOURCE_CLI = 'c';
export const CREDENTIAL_PATH_SOURCE_INSTANCE = 'i';
export const CREDENTIAL_PATH_SOURCE_OIDC_FILE = 'o';
export const CREDENTIAL_PATH_SOURCE_RSA_FILE = 'k';
export const CREDENTIAL_PATH_SOURCE_URI = 'h';
export const CREDENTIAL_PATH_SOURCE_EXTERNAL = 'x';
export const CREDENTIAL_PATH_SOURCE_MATERIAL = 'm';
export const CREDENTIAL_PATH_SOURCE_UNKNOWN = 'u';

export const CREDENTIAL_PATH_ACTION_INSTANCE_ROLE = 'f';
export const CREDENTIAL_PATH_ACTION_OIDC = 'w';
export const CREDENTIAL_PATH_ACTION_ASSUME_ROLE = 'r';
export const CREDENTIAL_PATH_ACTION_CLOUD_SSO = 'l';
export const CREDENTIAL_PATH_ACTION_OAUTH = 'v';
export const CREDENTIAL_PATH_ACTION_RSA = 'q';
export const CREDENTIAL_PATH_ACTION_OPAQUE = 'g';

export const CREDENTIAL_PATH_TYPE_AK = 'a';
export const CREDENTIAL_PATH_TYPE_STS = 't';
export const CREDENTIAL_PATH_TYPE_BEARER = 'b';
export const CREDENTIAL_PATH_TYPE_ID = 'd';
export const CREDENTIAL_PATH_TYPE_RSA = 'y';

function credentialPathSourceMatched(token: string): boolean {
  switch (token) {
    case 'p':
    case 'e':
    case 'j':
    case 's':
    case 'c':
    case 'i':
    case 'o':
    case 'h':
    case 'x':
    case 'm':
    case 'k':
    case 'u':
      return true;
    default:
      return false;
  }
}

/**
 * Report where the material fields came from when a provider accepts both
 * explicit parameters and environment fallbacks.
 */
export function credentialMaterialSource(explicit: number, env: number): string {
  if (env === 0) {
    return CREDENTIAL_PATH_SOURCE_PARAMS;
  }
  if (explicit === 0) {
    return CREDENTIAL_PATH_SOURCE_ENV;
  }
  return CREDENTIAL_PATH_SOURCE_MATERIAL;
}

/**
 * Report the final material type that this credential snapshot represents.
 * Only AK/SK and STS are represented by the Credentials model.
 */
export function materialTypeCode(securityToken: string): string {
  return securityToken ? CREDENTIAL_PATH_TYPE_STS : CREDENTIAL_PATH_TYPE_AK;
}

/**
 * Replace the source of an inner path with the outer source, keeping the
 * observed material and actions intact. Used when a profile provider drills
 * into another provider: the profile is the real origin of the material even
 * though the inner provider read it.
 */
export function rewriteCredentialPathSource(path: string, source: string): string {
  if (!path) {
    return '';
  }
  const tokens = path.split(',');
  if (tokens.length > 0 && credentialPathSourceMatched(tokens[0])) {
    tokens[0] = source;
    return tokens.join(',');
  }
  return source + ',' + path;
}

/**
 * Resolve the path for a profile wrapper whose inner provider did not report
 * one.
 */
export function credentialPathFromProfile(innerPath: string, source: string, securityToken: string): string {
  if (!innerPath) {
    return source + ',' + materialTypeCode(securityToken);
  }
  if (innerPath.startsWith(CREDENTIAL_PATH_SOURCE_PARAMS + ',')) {
    return source + innerPath.slice(CREDENTIAL_PATH_SOURCE_PARAMS.length);
  }
  return innerPath;
}

/**
 * Append one action and the final credential type to an already ordered path,
 * preserving duplicates.
 */
export function appendCredentialAction(path: string, action: string, typeCode: string): string {
  if (!path) {
    path = CREDENTIAL_PATH_SOURCE_UNKNOWN;
  }
  return path + ',' + action + ',' + typeCode;
}
