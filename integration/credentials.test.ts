import assert from 'assert';
import 'mocha';
import CredentialsClient, { Config } from '../src/client';

import { Request } from '../src/providers/http';

describe('credentials', () => {
  function roleClient(token?: string) {
    return new CredentialsClient(new Config({
      type: 'ram_role_arn',
      roleArn: 'acs:ram::123:role/test',
      accessKeyId: token ? 'session' : 'fixture',
      accessKeySecret: 'fixture',
      securityToken: token
    }));
  }

  it('RAM Role ARN forwards the STS token on the second exchange', async () => {
    let token: string;
    for (const expected of [undefined, 'session-token']) {
      const client = roleClient(token);
      (client.credential as any).provider.doRequest = async (request: Request) => {
        assert.strictEqual(request.queries.Action, 'AssumeRole');
        assert.strictEqual(request.queries.SecurityToken, expected);
        assert.strictEqual(request.bodyForm.RoleArn, 'acs:ram::123:role/test');
        return { statusCode: 200, body: Buffer.from(JSON.stringify({
          Credentials: {
            AccessKeyId: 'session', AccessKeySecret: 'fixture',
            SecurityToken: 'session-token', Expiration: '2099-01-01T00:00:00Z'
          }
        })) };
      };
      const credentials = await client.getCredential();
      assert.strictEqual(credentials.type, 'ram_role_arn');
      assert.strictEqual(credentials.securityToken, 'session-token');
      token = credentials.securityToken;
    }
  });

  it('RAM Role ARN propagates a rejected exchange', async () => {
    const client = roleClient();
    (client.credential as any).provider.doRequest = async () => ({
      statusCode: 403, headers: {}, body: Buffer.from('Denied')
    });
    await assert.rejects(client.getCredential(), /Denied/);
  });

  it('exchanges a GitHub OIDC token', async function () {
    if (process.env.SDK_OIDC_INTEGRATION !== '1') {
      return this.skip();
    }
    const client = new CredentialsClient(new Config({
      type: 'oidc_role_arn',
      roleArn: process.env.ALIBABA_CLOUD_ROLE_ARN,
      oidcProviderArn: process.env.ALIBABA_CLOUD_OIDC_PROVIDER_ARN,
      oidcTokenFilePath: process.env.ALIBABA_CLOUD_OIDC_TOKEN_FILE,
      roleSessionName: process.env.ALIBABA_CLOUD_ROLE_SESSION_NAME
    }));
    const credentials = await client.getCredential();
    assert.strictEqual(credentials.type, 'oidc_role_arn');
    assert.ok(credentials.accessKeyId && credentials.accessKeySecret && credentials.securityToken);
  });
});
