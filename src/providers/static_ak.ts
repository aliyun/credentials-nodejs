
import Credentials from '../credentials';
import CredentialsProvider from '../credentials_provider';
import {
  CREDENTIAL_PATH_SOURCE_PARAMS, CREDENTIAL_PATH_TYPE_AK, credentialMaterialSource,
} from './credential_path';

/**
 * @internal
 */
export class StaticAKCredentialsProviderBuilder {
  accessKeyId: string;
  accessKeySecret: string;
  source: string;

  public withAccessKeyId(accessKeyId: string): StaticAKCredentialsProviderBuilder {
    this.accessKeyId = accessKeyId;
    return this;
  }

  public withAccessKeySecret(accessKeySecret: string): StaticAKCredentialsProviderBuilder {
    this.accessKeySecret = accessKeySecret;
    return this;
  }

  public build(): StaticAKCredentialsProvider {
    let accessKeyId = this.accessKeyId;
    let accessKeySecret = this.accessKeySecret;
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

    const resolved = new StaticAKCredentialsProviderBuilder();
    resolved.accessKeyId = accessKeyId;
    resolved.accessKeySecret = accessKeySecret;
    resolved.source = credentialMaterialSource(explicit, env);
    return new StaticAKCredentialsProvider(resolved);
  }
}

/**
 * @internal
 */
export default class StaticAKCredentialsProvider implements CredentialsProvider {
  static builder(): StaticAKCredentialsProviderBuilder {
    return new StaticAKCredentialsProviderBuilder();
  }

  private readonly accessKeyId: string;
  private readonly accessKeySecret: string;
  private readonly source: string;

  public constructor(builder : StaticAKCredentialsProviderBuilder) {
    this.accessKeyId = builder.accessKeyId;
    this.accessKeySecret = builder.accessKeySecret;
    this.source = builder.source || CREDENTIAL_PATH_SOURCE_PARAMS;
  }

  getProviderName() : string {
    return 'static_ak';
  }

  async getCredentials() : Promise<Credentials> {
    const credentials = Credentials
      .builder()
      .withAccessKeyId(this.accessKeyId).withAccessKeySecret(this.accessKeySecret)
      .withProviderName('static_ak')
      .withCredentialPath(this.source + ',' + CREDENTIAL_PATH_TYPE_AK)
      .build();
    return credentials;
  }
}
