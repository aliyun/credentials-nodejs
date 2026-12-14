import DefaultCredential from './default_credential';
import ICredential from './icredential';
import Config from './config';
import { CREDENTIAL_PATH_SOURCE_PARAMS as CREDENTIAL_PATH_SOURCE_PARAMETER, CREDENTIAL_PATH_TYPE_BEARER } from './providers/credential_path';

export default class BearerTokenCredential extends DefaultCredential implements ICredential {

  constructor(bearerToken: string) {
    if (!bearerToken) {
      throw new Error('Missing required bearerToken option in config for bearer');
    }
    const conf = new Config({
      type: 'bearer'
    });
    super(conf);
    this.bearerToken = bearerToken;
  }

  async getCredential() {
    const credential = await super.getCredential();
    credential.credentialPath = CREDENTIAL_PATH_SOURCE_PARAMETER + ',' + CREDENTIAL_PATH_TYPE_BEARER;
    return credential;
  }
}
