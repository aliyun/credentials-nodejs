
import Credentials from '../credentials';
import CredentialsProvider from '../credentials_provider';
import {
  CREDENTIAL_PATH_SOURCE_PARAMS, CREDENTIAL_PATH_TYPE_STS, credentialMaterialSource,
} from './credential_path';

/**
 * @internal
 */
export class StaticSTSCredentialsProviderBuilder {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  source: string;

  public withAccessKeyId(accessKeyId: string): StaticSTSCredentialsProviderBuilder {
    this.accessKeyId = accessKeyId;
    return this;
  }

  public withAccessKeySecret(accessKeySecret: string): StaticSTSCredentialsProviderBuilder {
    this.accessKeySecret = accessKeySecret;
    return this;
  }

  public withSecurityToken(securityToken: string): StaticSTSCredentialsProviderBuilder {
    this.securityToken = securityToken;
    return this;
  }

  public build(): StaticSTSCredentialsProvider {
    let accessKeyId = this.accessKeyId;
    let accessKeySecret = this.accessKeySecret;
    let securityToken = this.securityToken;
    let explicit = 0;
    let env = 0;

    if (!accessKeyId) {
      accessKeyId = process.env['ALIBABA_CLOUD_ACCESS_KEY_ID'];
      env++;
    } else {
      explicit++;
    }

    if (!accessKeyId) {
      throw new Error('the access key id is empty');
    }

    if (!accessKeySecret) {
      accessKeySecret = process.env['ALIBABA_CLOUD_ACCESS_KEY_SECRET'];
      env++;
    } else {
      explicit++;
    }

    if (!accessKeySecret) {
      throw new Error('the access key secret is empty');
    }

    if (!securityToken) {
      securityToken = process.env['ALIBABA_CLOUD_SECURITY_TOKEN'];
      env++;
    } else {
      explicit++;
    }

    if (!securityToken) {
      throw new Error('the security token is empty');
    }

    const resolved = new StaticSTSCredentialsProviderBuilder();
    resolved.accessKeyId = accessKeyId;
    resolved.accessKeySecret = accessKeySecret;
    resolved.securityToken = securityToken;
    resolved.source = credentialMaterialSource(explicit, env);
    return new StaticSTSCredentialsProvider(resolved);
  }
}

/**
 * @internal
 */
export default class StaticSTSCredentialsProvider implements CredentialsProvider {
  static builder(): StaticSTSCredentialsProviderBuilder {
    return new StaticSTSCredentialsProviderBuilder();
  }

  private readonly accessKeyId: string;
  private readonly accessKeySecret: string;
  private readonly securityToken: string;
  private readonly source: string;

  public constructor(builder: StaticSTSCredentialsProviderBuilder) {
    this.accessKeyId = builder.accessKeyId;
    this.accessKeySecret = builder.accessKeySecret;
    this.securityToken = builder.securityToken;
    this.source = builder.source || CREDENTIAL_PATH_SOURCE_PARAMS;
  }

  getProviderName() : string {
    return 'static_sts';
  }

  async getCredentials(): Promise<Credentials> {
    return Credentials.builder()
      .withAccessKeyId(this.accessKeyId)
      .withAccessKeySecret(this.accessKeySecret)
      .withSecurityToken(this.securityToken)
      .withProviderName(this.getProviderName())
      .withCredentialPath(this.source + ',' + CREDENTIAL_PATH_TYPE_STS)
      .build();
  }
}
