export default class Credentials {
  readonly accessKeyId: string;
  readonly accessKeySecret: string;
  readonly securityToken: string;
  readonly providerName: string;
  readonly credentialPath?: string;

  constructor(builder : CredentialsBuilder) {
    this.accessKeyId = builder.accessKeyId;
    this.accessKeySecret = builder.accessKeySecret;
    this.securityToken = builder.securityToken;
    this.providerName = builder.providerName;
    this.credentialPath = builder.credentialPath;
  }

  static builder() : CredentialsBuilder {
    return new CredentialsBuilder();
  }
}

export class CredentialsBuilder {
  accessKeyId: string;
  accessKeySecret: string;
  securityToken: string;
  providerName: string;
  credentialPath?: string;

  public withAccessKeyId(value: string) {
    this.accessKeyId = value;
    return this;
  }

  public withAccessKeySecret(value: string) {
    this.accessKeySecret = value;
    return this;
  }

  public withSecurityToken(value: string) {
    this.securityToken = value;
    return this;
  }

  public withProviderName(value: string) {
    this.providerName = value;
    return this;
  }

  /**
   * Record the ordered source/action/type sequence observed while acquiring
   * these credentials (e.g. "e,a,r,t"). It travels with the same snapshot that
   * signs a request; empty for providers that cannot report it.
   */
  public withCredentialPath(value: string) {
    this.credentialPath = value;
    return this;
  }

  public build(): Credentials {
    return new Credentials(this);
  }
}
