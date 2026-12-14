import assert from 'assert';
import path from 'path';
import os from 'os';
import { mkdtempSync, mkdirSync, writeFileSync, unlinkSync, rmdirSync } from 'fs';
import { Request, Response } from '../../src/providers/http';

import CLIProfileCredentialsProvider, { getConfiguration, getProfile } from '../../src/providers/cli_profile';
import CredentialsProvider from '../../src/credentials_provider';
import ECSRAMRoleCredentialsProvider from '../../src/providers/ecs_ram_role';
import RAMRoleARNCredentialsProvider from '../../src/providers/ram_role_arn';
import OIDCRoleArnCredentialsProvider from '../../src/providers/oidc_role_arn';
import CloudSSOCredentialsProvider from '../../src/providers/cloud_sso';
import OAuthCredentialsProvider from '../../src/providers/oauth';
import ExternalCredentialsProvider from '../../src/providers/external';
import Credentials from '../../src/credentials';

function fixtureValue(...parts: string[]): string {
  return parts.join('');
}

describe('CLIProfileCredentialsProvider', function () {
  it('reloads the shared CloudSSO access token when refreshing credentials', async function () {
    const home = mkdtempSync(path.join(os.tmpdir(), 'cloud-sso-'));
    const configPath = path.join(home, '.aliyun/config.json');
    const sessionPath = path.join(home, '.aliyun/sso/company.json');
    mkdirSync(path.dirname(configPath));
    mkdirSync(path.dirname(sessionPath));
    writeFileSync(configPath, JSON.stringify({ current: 'dev', profiles: [{
      name: 'dev', mode: 'CloudSSO', sso_session: 'company',
      cloud_sso_account_id: 'account', cloud_sso_access_config: 'role',
    }] }));
    try {
      const cli = CLIProfileCredentialsProvider.builder().build();
      (cli as any).homedir = home;
      const conf = await getConfiguration(configPath);
      const provider = (cli as any).getCredentialsProvider(conf, 'dev');
      const authorization: string[] = [];
      provider.doRequest = async (request: Request) => {
        authorization.push(request.headers.Authorization);
        assert.deepStrictEqual(JSON.parse(request.bodyBytes.toString()), { AccountId: 'account', AccessConfigurationId: 'role' });
        return Response.builder().withStatusCode(200).withHeaders({}).withBody(Buffer.from(
          '{"CloudCredential":{"AccessKeyId":"ak","AccessKeySecret":"sk","SecurityToken":"sts","Expiration":"2099-01-01T00:00:00Z"}}',
        )).build();
      };
      await assert.rejects(() => provider.getCredentialsInternal(), /unable to read CloudSSO session/);
      writeFileSync(sessionPath, '{"name":"wrong","sign_in_url":"https://example.test"}');
      await assert.rejects(() => provider.getCredentialsInternal(), /invalid CloudSSO session/);
      writeFileSync(sessionPath, '{"name":"company","sign_in_url":"https://example.test","access_token":"expired","expires_at":1}');
      await assert.rejects(() => provider.getCredentialsInternal(), /expired/);
      conf.profiles[0].sso_session = '../outside';
      assert.throws(() => (cli as any).getCredentialsProvider(conf, 'dev'), /invalid CloudSSO session name/);
      for (const token of ['first', 'second']) {
        writeFileSync(sessionPath, JSON.stringify({
          name: 'company', sign_in_url: 'https://example.test/login',
          access_token: token, expires_at: 4102444800,
        }));
        await provider.getCredentialsInternal();
      }
      assert.deepStrictEqual(authorization, ['Bearer first', 'Bearer second']);
    } finally {
      try { unlinkSync(sessionPath); } catch (_) {}
      unlinkSync(configPath);
      rmdirSync(path.dirname(sessionPath));
      rmdirSync(path.dirname(configPath));
      rmdirSync(home);
    }
  });

  it('construct should ok', async function () {
    let b = CLIProfileCredentialsProvider.builder().build();
    assert.ok(!(b as any).profileName)

    // get from env
    process.env.ALIBABA_CLOUD_PROFILE = 'custom_profile';

    b = CLIProfileCredentialsProvider.builder().build();
    assert.strictEqual((b as any).profileName, 'custom_profile');

    b = CLIProfileCredentialsProvider.builder()
      .withProfileName('profilename')
      .build();
    assert.strictEqual((b as any).profileName, 'profilename');

    delete process.env.ALIBABA_CLOUD_PROFILE;
  });

  it('ALIBABA_CLOUD_CLI_PROFILE_DISABLED should ok', async function () {
    process.env.ALIBABA_CLOUD_CLI_PROFILE_DISABLED = 'true';
    try {
      CLIProfileCredentialsProvider.builder().build();
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, 'the CLI profile is disabled');
    }

    delete process.env.ALIBABA_CLOUD_CLI_PROFILE_DISABLED;
  });

  it('getConfiguration', async function () {
    try {
      await getConfiguration(path.join(__dirname, '../fixtures/inexist_cli_config.json'));
      assert.fail();
    } catch (ex) {
      assert.ok(ex.message.startsWith('reading aliyun cli config from '));
    }

    try {
      await getConfiguration(path.join(__dirname, '../fixtures/invalid_cli_config.json'))
    } catch (ex) {
      assert.ok(ex.message.startsWith('parse aliyun cli config from '))
    }

    try {
      await getConfiguration(path.join(__dirname, '../fixtures/mock_empty_cli_config.json'))
    } catch (ex) {
      assert.ok(ex.message.startsWith('no any configured profiles in '))
    }

    let conf = await getConfiguration(path.join(__dirname, '../fixtures/mock_cli_config.json'))

    assert.deepStrictEqual(conf, {
      current: 'default',
      profiles: [
        {
          mode: 'AK',
          name: 'default',
          access_key_id: 'akid',
          access_key_secret: 'secret',
        },
        {
          mode: 'AK',
          name: 'jacksontian',
          access_key_id: 'akid',
          access_key_secret: 'secret',
        },
      ]
    })

    try {
      getProfile(conf, 'inexists');
    } catch (ex) {
      assert.strictEqual(ex.message, "unable to get profile with 'inexists'");
    }

    let p = getProfile(conf, 'jacksontian');

    assert.strictEqual(p.name, 'jacksontian');
    assert.strictEqual(p.mode, 'AK');
  });

  it('getCredentialsProvider() should ok', async function () {
    const conf = {
      current: 'AK',
      profiles: [
        {
          mode: 'AK',
          name: 'AK',
          access_key_id: 'akid',
          access_key_secret: 'secret',
        },
        {
          mode: 'StsToken',
          name: 'StsToken',
          access_key_id: 'access_key_id',
          access_key_secret: fixtureValue('access_key', '_secret'),
          sts_token: 'sts_token',
        },
        {
          mode: 'RamRoleArn',
          name: 'RamRoleArn',
          access_key_id: 'akid',
          access_key_secret: 'secret',
          ram_role_arn: 'arn',
        },
        {
          mode: 'RamRoleArn',
          name: 'Invalid_RamRoleArn',
        },
        {
          mode: 'EcsRamRole',
          name: 'EcsRamRole',
          ram_role_name: 'rolename',
        },
        {
          mode: 'OIDC',
          name: 'OIDC',
          ram_role_arn: 'role_arn',
          oidc_token_file: 'path/to/oidc/file',
          oidc_provider_arn: 'provider_arn',
        },
        {
          mode: 'ChainableRamRoleArn',
          name: 'ChainableRamRoleArn',
          ram_role_arn: 'arn',
          source_profile: 'AK',
        },
        {
          mode: 'ChainableRamRoleArn',
          name: 'ChainableRamRoleArn2',
          source_profile: 'InvalidSource',
        },
        {
          mode: 'CloudSSO',
          name: 'CloudSSO',
          cloud_sso_sign_in_url: 'https://signin.aliyun.com',
          cloud_sso_account_id: '123456',
          cloud_sso_access_config: 'config',
          access_token: 'sso_token',
          cloud_sso_access_token_expire: Math.floor(Date.now() / 1000) + 3600,
        },
        {
          mode: 'CloudSSO',
          name: 'CloudSSO_Expired',
          cloud_sso_sign_in_url: 'https://signin.aliyun.com',
          cloud_sso_account_id: '123456',
          cloud_sso_access_config: 'config',
          access_token: fixtureValue('expired', '_token'),
          cloud_sso_access_token_expire: 0,
        },
        {
          mode: 'OAuth',
          name: 'OAuth_CN',
          oauth_site_type: 'CN',
          oauth_refresh_token: fixtureValue('refresh', 'Token'),
          oauth_access_token: fixtureValue('access', 'Token'),
          oauth_access_token_expire: Math.floor(Date.now() / 1000) + 3600,
        },
        {
          mode: 'OAuth',
          name: 'OAuth_INTL',
          oauth_site_type: 'INTL',
          oauth_refresh_token: fixtureValue('refresh', 'Token'),
          oauth_access_token: fixtureValue('access', 'Token'),
          oauth_access_token_expire: Math.floor(Date.now() / 1000) + 3600,
        },
        {
          mode: 'OAuth',
          name: 'OAuth_Invalid',
          oauth_site_type: 'INVALID',
        },
        {
          mode: 'External',
          name: 'External',
          process_command: '/bin/echo \'{"mode":"AK","access_key_id":"ak","access_key_secret":"sk"}\'',
        },
        {
          mode: 'Unsupported',
          name: 'Unsupported',
        },
      ],
    };

    let provider = CLIProfileCredentialsProvider.builder().build()
    try {
      await (provider as any).getCredentialsProvider(conf, 'inexist')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, "unable to get profile with 'inexist'")
    }

    // AK
    let cp = await (provider as any).getCredentialsProvider(conf, 'AK') as CredentialsProvider;
    assert.strictEqual(cp.getProviderName(), 'static_ak');
    let cc = await cp.getCredentials();

    assert.deepStrictEqual(cc, Credentials.builder()
      .withAccessKeyId('akid')
      .withAccessKeySecret('secret')
      .withProviderName('static_ak')
      .withCredentialPath('p,a')
      .build());

    // STS
    cp = await (provider as any).getCredentialsProvider(conf, 'StsToken') as CredentialsProvider;
    assert.strictEqual(cp.getProviderName(), 'static_sts');
    cc = await cp.getCredentials();

    assert.deepStrictEqual(cc, Credentials.builder()
      .withAccessKeyId('access_key_id')
      .withAccessKeySecret('access_key_secret')
      .withSecurityToken('sts_token')
      .withProviderName('static_sts')
      .withCredentialPath('p,t')
      .build());

    // RamRoleArn
    cp = await (provider as any).getCredentialsProvider(conf, 'RamRoleArn')

    assert.ok(cp instanceof RAMRoleARNCredentialsProvider)

    // RamRoleArn invalid ak
    try {
      await (provider as any).getCredentialsProvider(conf, 'Invalid_RamRoleArn')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, 'the access key id is empty')
    }

    // EcsRamRole
    cp = await (provider as any).getCredentialsProvider(conf, 'EcsRamRole')
    assert.ok(cp instanceof ECSRAMRoleCredentialsProvider)

    // OIDC
    cp = await (provider as any).getCredentialsProvider(conf, 'OIDC')
    assert.ok(cp instanceof OIDCRoleArnCredentialsProvider)

    // ChainableRamRoleArn
    cp = await (provider as any).getCredentialsProvider(conf, 'ChainableRamRoleArn')

    assert.ok(cp instanceof RAMRoleARNCredentialsProvider)


    // ChainableRamRoleArn with invalid source profile
    try {
      await (provider as any).getCredentialsProvider(conf, 'ChainableRamRoleArn2')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, "unable to get profile with 'InvalidSource'")
    }
    // CloudSSO
    cp = await (provider as any).getCredentialsProvider(conf, 'CloudSSO')
    assert.ok(cp instanceof CloudSSOCredentialsProvider)
    assert.strictEqual(cp.getProviderName(), 'cloud_sso');

    // CloudSSO with expired token
    try {
      await (provider as any).getCredentialsProvider(conf, 'CloudSSO_Expired')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, 'CloudSSO access token is empty or expired, please re-login with cli.');
    }

    // OAuth CN
    cp = await (provider as any).getCredentialsProvider(conf, 'OAuth_CN')
    assert.ok(cp instanceof OAuthCredentialsProvider)
    assert.strictEqual(cp.getProviderName(), 'oauth');

    // OAuth INTL
    cp = await (provider as any).getCredentialsProvider(conf, 'OAuth_INTL')
    assert.ok(cp instanceof OAuthCredentialsProvider)

    // OAuth with invalid site type
    try {
      await (provider as any).getCredentialsProvider(conf, 'OAuth_Invalid')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, 'invalid OAuth site type, support CN or INTL');
    }

    // External
    cp = await (provider as any).getCredentialsProvider(conf, 'External')
    assert.ok(cp instanceof ExternalCredentialsProvider)
    assert.strictEqual(cp.getProviderName(), 'external');

    // Unsupported
    try {
      await (provider as any).getCredentialsProvider(conf, 'Unsupported')
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, "unsupported profile mode 'Unsupported'")
    }
  });

  it('getCredentials() should ok', async function () {
    let provider = CLIProfileCredentialsProvider.builder().build();
    (provider as any).homedir = '';

    try {
      await (provider as any).getCredentials();
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, 'cannot found home dir')
    }

    (provider as any).homedir = '/path/invalid/home/dir';
    try {
      await (provider as any).getCredentials();
      assert.fail();
    } catch (ex) {
      const expected = path.join('/path/invalid/home/dir', '.aliyun', 'config.json');
      assert.strictEqual(ex.message, `reading aliyun cli config from '${expected}' failed.`)
    }

    // get credentials by current profile
    provider = CLIProfileCredentialsProvider.builder().build();
    (provider as any).homedir = path.join(__dirname, '../fixtures');
    let cc = await (provider as any).getCredentials();
    assert.deepStrictEqual(cc, Credentials.builder()
      .withAccessKeyId('akid')
      .withAccessKeySecret('secret')
      .withProviderName('cli_profile/static_ak')
      .withCredentialPath('c,a')
      .build());

    provider = CLIProfileCredentialsProvider.builder()
      .withProfileName('inexist')
      .build();
    (provider as any).homedir = path.join(__dirname, '../fixtures');
    try {
      await (provider as any).getCredentials();
      assert.fail();
    } catch (ex) {
      assert.strictEqual(ex.message, "unable to get profile with 'inexist'")
    }

    // The get_credentials_error profile is invalid
    provider = CLIProfileCredentialsProvider.builder()
      .withProfileName('get_credentials_error')
      .build();
    (provider as any).homedir = path.join(__dirname, '../fixtures');
    try {
      await (provider as any).getCredentials();
      assert.fail();
    } catch (ex) {
      assert.ok(ex.message.includes('InvalidAccessKeyId.NotFound'));
    }

    // get credentials again
    try {
      await (provider as any).getCredentials();
      assert.fail();
    } catch (ex) {
      assert.ok(ex.message.includes('InvalidAccessKeyId.NotFound'));
    }
  });


  it('default config path uses path.join', async function () {
    const provider = CLIProfileCredentialsProvider.builder().build();
    (provider as any).homedir = path.join(__dirname, '../fixtures');
    const expected = path.join((provider as any).homedir, '.aliyun', 'config.json');
    assert.ok(expected.endsWith(path.join('.aliyun', 'config.json')));
    const cc = await provider.getCredentials();
    assert.strictEqual(cc.accessKeyId, 'akid');
  });

  it('OAuth token update callback should overwrite existing config.json', async function () {
    const fs = require('fs');
    const os = require('os');
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-oauth-'));
    const aliyunDir = path.join(tempDir, '.aliyun');
    fs.mkdirSync(aliyunDir);
    const cfgPath = path.join(aliyunDir, 'config.json');
    const conf = {
      current: 'OAuth_CN',
      future_config: { empty: {}, nullable: null as null },
      profiles: [
        {
          mode: 'OAuth',
          name: 'OAuth_CN',
          oauth_site_type: 'CN',
          oauth_refresh_token: fixtureValue('old', '_refresh'),
          oauth_access_token: 'old_access',
          oauth_access_token_expire: Math.floor(Date.now() / 1000) + 3600,
        },
        {
          mode: 'ChainableRamRoleArn',
          name: 'via_oauth',
          source_profile: 'OAuth_CN',
          ram_role_arn: 'arn',
        },
        { mode: 'CloudSSO', name: 'shared', sso_session: 'company', future_profile: { empty: {} } },
      ],
    };
    fs.writeFileSync(cfgPath, JSON.stringify(conf, null, 4));

    try {
      const provider = CLIProfileCredentialsProvider.builder()
        .withProfileName('OAuth_CN')
        .build();
      (provider as any).homedir = tempDir;

      const callback = (provider as any).createOAuthTokenUpdateCallback(conf, 'OAuth_CN');
      await callback('new_refresh', 'new_access', 'ak', 'sk', 'sts', 111, 222);

      const updated = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.strictEqual(updated.profiles[0].oauth_refresh_token, 'new_refresh');
      assert.strictEqual(updated.profiles[0].oauth_access_token, 'new_access');
      assert.strictEqual(updated.profiles[0].access_key_id, 'ak');
      assert.strictEqual(updated.profiles[0].access_key_secret, 'sk');
      assert.strictEqual(updated.profiles[0].sts_token, 'sts');
      assert.strictEqual(updated.profiles[0].oauth_access_token_expire, 111);
      assert.strictEqual(updated.profiles[0].sts_expiration, 222);

      const viaCallback = (provider as any).createOAuthTokenUpdateCallback(conf, 'via_oauth');
      await viaCallback('chain_refresh', 'chain_access', 'ak2', 'sk2', 'sts2', 333, 444);
      const chained = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.deepStrictEqual(chained.future_config, conf.future_config);
      assert.deepStrictEqual(chained.profiles[2], conf.profiles[2]);
      assert.strictEqual(chained.profiles[0].oauth_refresh_token, 'chain_refresh');

      const noop = (provider as any).createOAuthTokenUpdateCallback(conf, 'missing');
      await noop('x', 'y', 'a', 'b', 'c', 1, 2);

      (provider as any).homedir = path.join(tempDir, 'not-exist');
      const broken = (provider as any).createOAuthTokenUpdateCallback(conf, 'OAuth_CN');
      await broken('x', 'y', 'a', 'b', 'c', 1, 2);
    } finally {
      try {
        fs.unlinkSync(cfgPath);
        fs.rmdirSync(aliyunDir);
        fs.rmdirSync(tempDir);
      } catch (e) { /* ignore */ }
    }
  });

  it('External credential update callback should overwrite existing config.json', async function () {
    const fs = require('fs');
    const os = require('os');
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cred-ext-'));
    const aliyunDir = path.join(tempDir, '.aliyun');
    fs.mkdirSync(aliyunDir);
    const cfgPath = path.join(aliyunDir, 'config.json');
    const conf = {
      current: 'External',
      future_config: { empty: {}, nullable: null as null },
      profiles: [
        {
          mode: 'External',
          name: 'External',
          process_command: 'echo',
          access_key_id: 'old',
          access_key_secret: 'old',
        },
        {
          mode: 'ChainableRamRoleArn',
          name: 'via_ext',
          source_profile: 'External',
          ram_role_arn: 'arn',
        },
        { mode: 'CloudSSO', name: 'shared', sso_session: 'company', future_profile: { empty: {} } },
      ],
    };
    fs.writeFileSync(cfgPath, JSON.stringify(conf, null, 4));

    try {
      const provider = CLIProfileCredentialsProvider.builder()
        .withProfileName('External')
        .build();
      (provider as any).homedir = tempDir;

      const callback = (provider as any).createExternalCredentialUpdateCallback(conf, 'External');
      await callback('new_ak', 'new_sk', 'new_sts', 999);
      const updated = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.strictEqual(updated.profiles[0].access_key_id, 'new_ak');
      assert.strictEqual(updated.profiles[0].access_key_secret, 'new_sk');
      assert.strictEqual(updated.profiles[0].sts_token, 'new_sts');
      assert.strictEqual(updated.profiles[0].sts_expiration, 999);

      const viaCallback = (provider as any).createExternalCredentialUpdateCallback(conf, 'via_ext');
      await viaCallback('ak2', 'sk2', 'sts2', 1000);
      const chained = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.deepStrictEqual(chained.future_config, conf.future_config);
      assert.deepStrictEqual(chained.profiles[2], conf.profiles[2]);
      assert.strictEqual(chained.profiles[0].access_key_id, 'ak2');

      const noop = (provider as any).createExternalCredentialUpdateCallback(conf, 'missing');
      await noop('a', 'b', 'c', 1);

      (provider as any).homedir = path.join(tempDir, 'not-exist');
      const broken = (provider as any).createExternalCredentialUpdateCallback(conf, 'External');
      await broken('a', 'b', 'c', 1);
    } finally {
      try {
        fs.unlinkSync(cfgPath);
        fs.rmdirSync(aliyunDir);
        fs.rmdirSync(tempDir);
      } catch (e) { /* ignore */ }
    }
  });

});
