import 'mocha';
import assert from 'assert';
import os from 'os';
import path from 'path';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'fs';

import StaticAKCredentialsProvider from '../../src/providers/static_ak';
import StaticSTSCredentialsProvider from '../../src/providers/static_sts';
import EnvironmentVariableCredentialsProvider from '../../src/providers/env';
import ECSRAMRoleCredentialsProvider from '../../src/providers/ecs_ram_role';
import OIDCRoleArnCredentialsProvider from '../../src/providers/oidc_role_arn';
import RAMRoleARNCredentialsProvider from '../../src/providers/ram_role_arn';
import CLIProfileCredentialsProvider from '../../src/providers/cli_profile';
import CloudSSOCredentialsProvider from '../../src/providers/cloud_sso';
import OAuthCredentialsProvider from '../../src/providers/oauth';
import CredentialsProvider from '../../src/credentials_provider';
import Credentials from '../../src/credentials';
import { Session, SessionCredentialProvider } from '../../src/providers/session';
import { Request, Response } from '../../src/providers/http';
import {
  credentialMaterialSource,
  materialTypeCode,
  rewriteCredentialPathSource,
  credentialPathFromProfile,
  appendCredentialAction,
} from '../../src/providers/credential_path';

const ENV_KEYS = [
  'ALIBABA_CLOUD_ACCESS_KEY_ID',
  'ALIBABA_CLOUD_ACCESS_KEY_SECRET',
  'ALIBABA_CLOUD_SECURITY_TOKEN',
  'ALIBABA_CLOUD_OIDC_TOKEN',
  'ALIBABA_CLOUD_OIDC_TOKEN_FILE',
  'ALIBABA_CLOUD_ROLE_ARN',
  'ALIBABA_CLOUD_OIDC_PROVIDER_ARN',
  'ALIBABA_CLOUD_ROLE_SESSION_NAME',
  'ALIBABA_CLOUD_STS_REGION',
];

function clearEnv() {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

function stsOk(): Response {
  return stsWith('sts-ak', '2099-01-01T00:00:00Z');
}

function stsWith(accessKeyId: string, expiration: string): Response {
  return Response.builder()
    .withStatusCode(200)
    .withBody(Buffer.from(JSON.stringify({
      Credentials: {
        AccessKeyId: accessKeyId,
        AccessKeySecret: 'sk',
        SecurityToken: 'tok',
        Expiration: expiration,
      },
    })))
    .build();
}

function sequenceProvider(entries: Array<{ path: string, accessKeyId: string }>): CredentialsProvider {
  let index = 0;
  return {
    async getCredentials(): Promise<Credentials> {
      const entry = entries[Math.min(index++, entries.length - 1)];
      return Credentials.builder()
        .withAccessKeyId(entry.accessKeyId)
        .withAccessKeySecret('sk')
        .withSecurityToken('')
        .withProviderName('custom')
        .withCredentialPath(entry.path)
        .build();
    },
    getProviderName(): string {
      return 'custom';
    },
  };
}

function fakeProvider(path: string, securityToken: string): CredentialsProvider {
  return {
    async getCredentials(): Promise<Credentials> {
      return Credentials.builder()
        .withAccessKeyId('ak')
        .withAccessKeySecret('sk')
        .withSecurityToken(securityToken)
        .withProviderName('custom')
        .withCredentialPath(path)
        .build();
    },
    getProviderName(): string {
      return 'custom';
    },
  };
}

describe('credential path producer vectors', function () {
  let savedEnv: { [key: string]: string | undefined };

  beforeEach(function () {
    savedEnv = {};
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
    }
    clearEnv();
  });

  afterEach(function () {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  describe('static AK/STS', function () {
    it('reports parameter provenance when constructed without builder defaults', async function () {
      const ak = new StaticAKCredentialsProvider(StaticAKCredentialsProvider.builder()
        .withAccessKeyId('ak').withAccessKeySecret('sk'));
      const sts = new StaticSTSCredentialsProvider(StaticSTSCredentialsProvider.builder()
        .withAccessKeyId('ak').withAccessKeySecret('sk').withSecurityToken('token'));
      assert.strictEqual((await ak.getCredentials()).credentialPath, 'p,a');
      assert.strictEqual((await sts.getCredentials()).credentialPath, 'p,t');
    });

    it('static AK from parameters is p,a', async function () {
      const p = StaticAKCredentialsProvider.builder()
        .withAccessKeyId('ak').withAccessKeySecret('sk').build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'p,a');
    });

    it('static AK from environment is e,a', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      const p = StaticAKCredentialsProvider.builder().build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,a');
    });

    it('static AK mixed parameters and environment is m,a', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk-from-env';
      const p = StaticAKCredentialsProvider.builder()
        .withAccessKeyId('ak-from-param').build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'm,a');
    });

    it('static STS from parameters is p,t', async function () {
      const p = StaticSTSCredentialsProvider.builder()
        .withAccessKeyId('ak').withAccessKeySecret('sk').withSecurityToken('token').build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'p,t');
    });

    it('static STS from environment is e,t', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      process.env.ALIBABA_CLOUD_SECURITY_TOKEN = 'token';
      const p = StaticSTSCredentialsProvider.builder().build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,t');
    });

    it('reused static AK builder keeps environment provenance across builds', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      const builder = StaticAKCredentialsProvider.builder();
      const first = await builder.build().getCredentials();
      const second = await builder.build().getCredentials();
      assert.strictEqual(first.credentialPath, 'e,a');
      assert.strictEqual(second.credentialPath, 'e,a');
      assert.strictEqual(first.accessKeyId, 'ak');
      assert.strictEqual(second.accessKeyId, 'ak');
    });

    it('reused static STS builder keeps environment provenance across builds', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      process.env.ALIBABA_CLOUD_SECURITY_TOKEN = 'tok';
      const builder = StaticSTSCredentialsProvider.builder();
      const first = await builder.build().getCredentials();
      const second = await builder.build().getCredentials();
      assert.strictEqual(first.credentialPath, 'e,t');
      assert.strictEqual(second.credentialPath, 'e,t');
      assert.strictEqual(first.accessKeyId, 'ak');
      assert.strictEqual(second.accessKeyId, 'ak');
      assert.strictEqual(first.securityToken, 'tok');
      assert.strictEqual(second.securityToken, 'tok');
    });
  });

  describe('environment provider', function () {
    it('environment AK is e,a', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      const p = EnvironmentVariableCredentialsProvider.builder().build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,a');
    });

    it('environment STS is e,t', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      process.env.ALIBABA_CLOUD_SECURITY_TOKEN = 'token';
      const p = EnvironmentVariableCredentialsProvider.builder().build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,t');
    });
  });

  it('instance role is i,f,t', async function () {
    const p = ECSRAMRoleCredentialsProvider.builder()
      .withRoleName('rolename').withDisableIMDSv1(true).build();
    try {
      (p as any).doRequest = async function (request: Request) {
        if (request.path === '/latest/api/token') {
          return Response.builder().withStatusCode(200).withBody(Buffer.from('metadata-token')).build();
        }
        return Response.builder().withStatusCode(200).withBody(Buffer.from(JSON.stringify({
          AccessKeyId: 'ecs-ak', AccessKeySecret: 'ecs-sk', SecurityToken: 'ecs-token',
          Expiration: '2099-01-01T00:00:00Z', Code: 'Success',
        }))).build();
      };
      const cc = await p.getCredentials();
      assert.strictEqual(cc.credentialPath, 'i,f,t');
    } finally {
      p.close();
    }
  });

  describe('OIDC role arn', function () {
    it('distinguishes inline tokens from files without builder defaults', async function () {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'token');
      writeFileSync(tokenFile, 'file-token');
      try {
        const builder = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn').withOIDCProviderArn('providerArn')
          .withRoleSessionName('session').withDurationSeconds(3600)
          .withStsEndpoint('sts.aliyuncs.com').withOIDCTokenFilePath(tokenFile);
        const fromFile = new OIDCRoleArnCredentialsProvider(builder);
        const fromToken = new OIDCRoleArnCredentialsProvider(builder.withOIDCToken('inline-token'));
        for (const provider of [fromFile, fromToken]) {
          (provider as any).doRequest = async () => stsOk();
        }
        assert.strictEqual((await fromFile.getCredentials()).credentialPath, 'p,o,w,t');
        assert.strictEqual((await fromToken.getCredentials()).credentialPath, 'p,w,t');
      } finally {
        unlinkSync(tokenFile);
        rmdirSync(dir);
      }
    });

    it('environment token is e,w,t', async function () {
      process.env.ALIBABA_CLOUD_OIDC_TOKEN = 'raw-oidc-token';
      const builder = OIDCRoleArnCredentialsProvider.builder()
        .withRoleArn('roleArn')
        .withOIDCProviderArn('acs:ram::1:oidc-provider/test');
      for (const provider of [builder.build(), builder.build()]) {
        (provider as any).doRequest = async function () {
          return stsOk();
        };
        const cc = await provider.getCredentials();
        assert.strictEqual(cc.credentialPath, 'e,w,t');
      }
    });

    it('environment token file is e,o,w,t', async function () {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'token');
      writeFileSync(tokenFile, 'file-oidc-token');
      process.env.ALIBABA_CLOUD_OIDC_TOKEN_FILE = tokenFile;
      try {
        const builder = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn')
          .withOIDCProviderArn('acs:ram::1:oidc-provider/test');
        for (const provider of [builder.build(), builder.build()]) {
          (provider as any).doRequest = async function () {
            return stsOk();
          };
          const cc = await provider.getCredentials();
          assert.strictEqual(cc.credentialPath, 'e,o,w,t');
        }
      } finally {
        unlinkSync(tokenFile);
        rmdirSync(dir);
      }
    });

    it('parameter token file is p,o,w,t', async function () {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'token');
      writeFileSync(tokenFile, 'file-oidc-token');
      try {
        const p = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn')
          .withOIDCProviderArn('acs:ram::1:oidc-provider/test')
          .withOIDCTokenFilePath(tokenFile)
          .build();
        (p as any).doRequest = async function () {
          return stsOk();
        };
        const cc = await p.getCredentials();
        assert.strictEqual(cc.credentialPath, 'p,o,w,t');
      } finally {
        unlinkSync(tokenFile);
        rmdirSync(dir);
      }
    });

    it('parameter token is p,w,t', async function () {
      const p = OIDCRoleArnCredentialsProvider.builder()
        .withRoleArn('roleArn')
        .withOIDCProviderArn('acs:ram::1:oidc-provider/test')
        .withOIDCToken('raw-oidc-token')
        .build();
      (p as any).doRequest = async function () {
        return stsOk();
      };
      const cc = await p.getCredentials();
      assert.strictEqual(cc.credentialPath, 'p,w,t');
    });

    it('explicit token file wins over environment token', async function () {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'token');
      writeFileSync(tokenFile, 'file');
      process.env.ALIBABA_CLOUD_OIDC_TOKEN = 'env';
      try {
        let sentToken: string;
        const p = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn')
          .withOIDCProviderArn('acs:ram::1:oidc-provider/test')
          .withOIDCTokenFilePath(tokenFile)
          .build();
        (p as any).doRequest = async function (req: Request) {
          sentToken = req.bodyForm['OIDCToken'];
          return stsOk();
        };
        const cc = await p.getCredentials();
        assert.strictEqual(sentToken, 'file');
        assert.strictEqual(cc.credentialPath, 'p,o,w,t');
      } finally {
        unlinkSync(tokenFile);
        rmdirSync(dir);
      }
    });

    it('unreadable explicit token file does not fall back to environment token', async function () {
      process.env.ALIBABA_CLOUD_OIDC_TOKEN = 'env';
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'missing');
      let requested = false;
      try {
        const p = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn')
          .withOIDCProviderArn('acs:ram::1:oidc-provider/test')
          .withOIDCTokenFilePath(tokenFile)
          .build();
        (p as any).doRequest = async function () {
          requested = true;
          return stsOk();
        };
        await assert.rejects(() => p.getCredentials(), /ENOENT/);
        assert.strictEqual(requested, false);
      } finally {
        rmdirSync(dir);
      }
    });

    it('explicit inline token wins over token file and environment token', async function () {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'oidc-path-'));
      const tokenFile = path.join(dir, 'token');
      writeFileSync(tokenFile, 'file');
      process.env.ALIBABA_CLOUD_OIDC_TOKEN = 'env';
      try {
        let sentToken: string;
        const p = OIDCRoleArnCredentialsProvider.builder()
          .withRoleArn('roleArn')
          .withOIDCProviderArn('acs:ram::1:oidc-provider/test')
          .withOIDCTokenFilePath(tokenFile)
          .withOIDCToken('inline')
          .build();
        (p as any).doRequest = async function (req: Request) {
          sentToken = req.bodyForm['OIDCToken'];
          return stsOk();
        };
        const cc = await p.getCredentials();
        assert.strictEqual(sentToken, 'inline');
        assert.strictEqual(cc.credentialPath, 'p,w,t');
      } finally {
        unlinkSync(tokenFile);
        rmdirSync(dir);
      }
    });
  });

  describe('ram role arn', function () {
    it('env AK assumed role is e,a,r,t', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      const inner = EnvironmentVariableCredentialsProvider.builder().build();
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      (p as any).doRequest = async function () {
        return stsOk();
      };
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,a,r,t');
    });

    it('env STS assumed role is e,t,r,t', async function () {
      process.env.ALIBABA_CLOUD_ACCESS_KEY_ID = 'ak';
      process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET = 'sk';
      process.env.ALIBABA_CLOUD_SECURITY_TOKEN = 'token';
      const inner = EnvironmentVariableCredentialsProvider.builder().build();
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      (p as any).doRequest = async function () {
        return stsOk();
      };
      assert.strictEqual((await p.getCredentials()).credentialPath, 'e,t,r,t');
    });

    it('falls back to unknown source when no inner path exists', async function () {
      const inner = sequenceProvider([{ path: '', accessKeyId: 'i1' }]);
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      assert.strictEqual(p.getCredentialPath(), 'u,r,t');
      (p as any).doRequest = async function () {
        return stsWith('s1', '2099-01-01T00:00:00Z');
      };
      const cc = await p.getCredentials();
      assert.strictEqual(cc.credentialPath, 'u,r,t');
    });

    it('failed refresh keeps the cached session and its original path', async function () {
      const inner = sequenceProvider([
        { path: 'p,a', accessKeyId: 'i1' },
        { path: 'e,a', accessKeyId: 'i2' },
      ]);
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      (p as any).doRequest = async function () {
        return stsWith('s1', '2099-01-01T00:00:00Z');
      };
      const first = await p.getCredentials();
      assert.strictEqual(first.accessKeyId, 's1');
      assert.strictEqual(first.credentialPath, 'p,a,r,t');
      (p as any).expirationTimestamp = Date.now() / 1000;
      (p as any).refreshTimestamp();
      (p as any).doRequest = async function () {
        throw new Error('mock refresh failure');
      };
      const cached = await p.getCredentials();
      assert.strictEqual(cached.accessKeyId, 's1');
      assert.strictEqual(cached.credentialPath, 'p,a,r,t');
      assert.strictEqual(p.getCredentialPath(), 'p,a,r,t');
    });

    it('expired replacement keeps the cached session and its original path', async function () {
      const inner = sequenceProvider([
        { path: 'p,a', accessKeyId: 'i1' },
        { path: 'e,a', accessKeyId: 'i2' },
      ]);
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      const future = new Date(Date.now() + 950 * 1000).toISOString();
      (p as any).doRequest = async function () {
        return stsWith('s1', future);
      };
      const first = await p.getCredentials();
      assert.strictEqual(first.accessKeyId, 's1');
      assert.strictEqual(first.credentialPath, 'p,a,r,t');
      (p as any).prefetchTime = 1000;
      (p as any).prefetchTimestamp = Date.now() + 100000;
      (p as any).doRequest = async function () {
        return stsWith('s2', '2000-01-01T00:00:00Z');
      };
      const cached = await p.getCredentials();
      assert.strictEqual(cached.accessKeyId, 's1');
      assert.strictEqual(cached.credentialPath, 'p,a,r,t');
      assert.strictEqual(p.getCredentialPath(), 'p,a,r,t');
    });

    it('concurrent refreshes keep each session path with its material', async function () {
      const inner = sequenceProvider([
        { path: 'p,a', accessKeyId: 'i1' },
        { path: 'e,a', accessKeyId: 'i2' },
      ]);
      const p = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(inner).withRoleArn('roleArn').build();
      let releaseFirst: (response: Response) => void;
      const firstResponse = new Promise<Response>((resolve) => {
        releaseFirst = resolve;
      });
      let firstStarted: () => void;
      const started = new Promise<void>((resolve) => {
        firstStarted = resolve;
      });
      (p as any).doRequest = async function (req: Request) {
        if (req.queries['AccessKeyId'] === 'i1') {
          firstStarted();
          return firstResponse;
        }
        return stsWith('s2', '2099-01-01T00:00:00Z');
      };
      const first = p.getCredentials();
      await started;
      const second = await p.getCredentials();
      releaseFirst(stsWith('s1', '2099-01-01T00:00:00Z'));
      const firstCredentials = await first;
      assert.strictEqual(firstCredentials.accessKeyId, 's1');
      assert.strictEqual(firstCredentials.credentialPath, 'p,a,r,t');
      assert.strictEqual(second.accessKeyId, 's2');
      assert.strictEqual(second.credentialPath, 'e,a,r,t');
    });
  });

  describe('cli profile', function () {
    it('cli profile of static AK is c,a', async function () {
      const p = CLIProfileCredentialsProvider.builder().build();
      (p as any).innerProvider = StaticAKCredentialsProvider.builder()
        .withAccessKeyId('ak').withAccessKeySecret('sk').build();
      assert.strictEqual((await p.getCredentials()).credentialPath, 'c,a');
    });

    it('cli profile of ram role arn is c,a,r,t', async function () {
      const inner = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(StaticAKCredentialsProvider.builder()
          .withAccessKeyId('ak').withAccessKeySecret('sk').build())
        .withRoleArn('roleArn').build();
      (inner as any).doRequest = async function () {
        return stsOk();
      };
      const p = CLIProfileCredentialsProvider.builder().build();
      (p as any).innerProvider = inner;
      assert.strictEqual((await p.getCredentials()).credentialPath, 'c,a,r,t');
    });

    it('cli profile of double ram role arn is c,a,r,t,r,t', async function () {
      const base = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(StaticAKCredentialsProvider.builder()
          .withAccessKeyId('ak').withAccessKeySecret('sk').build())
        .withRoleArn('roleArn').build();
      (base as any).doRequest = async function () {
        return stsOk();
      };
      const outer = RAMRoleARNCredentialsProvider.builder()
        .withCredentialsProvider(base).withRoleArn('roleArn2').build();
      (outer as any).doRequest = async function () {
        return stsOk();
      };
      const p = CLIProfileCredentialsProvider.builder().build();
      (p as any).innerProvider = outer;
      assert.strictEqual((await p.getCredentials()).credentialPath, 'c,a,r,t,r,t');
    });

    it('cli profile falls back to c,t when the inner path is absent', async function () {
      const p = CLIProfileCredentialsProvider.builder().build();
      (p as any).innerProvider = fakeProvider('', 'token');
      assert.strictEqual((await p.getCredentials()).credentialPath, 'c,t');
    });
  });

  describe('session providers', function () {
    it('cloud sso is p,l,t', async function () {
      const p = CloudSSOCredentialsProvider.builder()
        .withSignInUrl('https://signin.aliyun.com')
        .withAccountId('123456')
        .withAccessConfig('config')
        .withAccessToken('token')
        .withAccessTokenExpire(Math.floor(Date.now() / 1000) + 1000)
        .build();
      (p as any).doRequest = async function () {
        return Response.builder().withStatusCode(200).withHeaders({}).withBody(Buffer.from(
          '{"CloudCredential":{"AccessKeyId":"ak","AccessKeySecret":"sk","SecurityToken":"sts","Expiration":"2099-01-01T00:00:00Z"}}',
        )).build();
      };
      const cc = await p.getCredentials();
      assert.strictEqual(cc.credentialPath, 'p,l,t');
    });

    it('oauth is p,v,t', async function () {
      const p = OAuthCredentialsProvider.builder()
        .withClientId('clientId')
        .withSignInUrl('https://oauth.aliyun.com')
        .withAccessToken('token')
        .withAccessTokenExpire(Math.floor(Date.now() / 1000) + 2000)
        .build();
      (p as any).doRequest = async function () {
        return Response.builder().withStatusCode(200).withHeaders({}).withBody(Buffer.from(
          '{"accessKeyId":"ak","accessKeySecret":"sk","securityToken":"sts","expiration":"2099-01-01T00:00:00Z"}',
        )).build();
      };
      const cc = await p.getCredentials();
      assert.strictEqual(cc.credentialPath, 'p,v,t');
    });

    it('the base session provider reports an empty path', async function () {
      class BareSessionProvider extends SessionCredentialProvider {
        constructor() {
          super();
          this.refresher = async () => new Session('ak', 'sk', 'sts', '2099-01-01T00:00:00Z');
        }
        getProviderName(): string {
          return 'bare';
        }
      }
      const cc = await new BareSessionProvider().getCredentials();
      assert.strictEqual(cc.credentialPath, '');
    });
  });

  describe('path helpers', function () {
    it('resolves material source by provenance', function () {
      assert.strictEqual(credentialMaterialSource(2, 0), 'p');
      assert.strictEqual(credentialMaterialSource(0, 2), 'e');
      assert.strictEqual(credentialMaterialSource(1, 1), 'm');
    });

    it('derives material type from the security token', function () {
      assert.strictEqual(materialTypeCode('token'), 't');
      assert.strictEqual(materialTypeCode(''), 'a');
      assert.strictEqual(materialTypeCode(undefined as any), 'a');
    });

    it('rewrites only the source token', function () {
      assert.strictEqual(rewriteCredentialPathSource('p,a,r,t', 'c'), 'c,a,r,t');
      assert.strictEqual(rewriteCredentialPathSource('', 'c'), '');
      assert.strictEqual(rewriteCredentialPathSource('r,t', 'c'), 'c,r,t');
    });

    it('derives profile paths with a material fallback', function () {
      assert.strictEqual(credentialPathFromProfile('p,a,r,t', 'c', 'token'), 'c,a,r,t');
      assert.strictEqual(credentialPathFromProfile('', 'c', 'token'), 'c,t');
      assert.strictEqual(credentialPathFromProfile('', 's', ''), 's,a');
      assert.strictEqual(credentialPathFromProfile('m,t', 'c', 'token'), 'm,t');
      assert.strictEqual(credentialPathFromProfile('i,f,t', 'c', 'token'), 'i,f,t');
      assert.strictEqual(credentialPathFromProfile('e,w,t', 'c', 'token'), 'e,w,t');
    });

    it('appends actions preserving order and duplicates', function () {
      assert.strictEqual(appendCredentialAction('p,a', 'r', 't'), 'p,a,r,t');
      assert.strictEqual(appendCredentialAction('p,a,r,t', 'r', 't'), 'p,a,r,t,r,t');
      assert.strictEqual(appendCredentialAction('', 'r', 't'), 'u,r,t');
    });
  });
});
