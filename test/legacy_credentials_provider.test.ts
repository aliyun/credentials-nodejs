import * as assert from 'assert';
import Credentials from '../src/credentials';
import CredentialsProvider from '../src/credentials_provider';

// A provider written against the released public type: it returns a credentials
// object without the optional credentialPath field. This must keep compiling.
class LegacyCredentialsProvider implements CredentialsProvider {
  async getCredentials(): Promise<Credentials> {
    return {
      accessKeyId: 'ak',
      accessKeySecret: 'sk',
      securityToken: 'token',
      providerName: 'env/static_sts',
    };
  }

  getProviderName(): string {
    return 'env/static_sts';
  }
}

describe('legacy credentials provider compatibility', () => {
  it('accepts a credentials object without credentialPath', async () => {
    const provider: CredentialsProvider = new LegacyCredentialsProvider();
    const credentials = await provider.getCredentials();
    assert.strictEqual(credentials.accessKeyId, 'ak');
    assert.strictEqual(credentials.credentialPath, undefined);
  });

  it('builder still records an optional credentialPath', () => {
    const credentials = Credentials.builder()
      .withAccessKeyId('ak')
      .withAccessKeySecret('sk')
      .withProviderName('env/static_sts')
      .withCredentialPath('e,t')
      .build();
    assert.strictEqual(credentials.credentialPath, 'e,t');
  });
});
