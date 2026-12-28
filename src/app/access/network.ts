import ipaddr from "ipaddr.js";

import { localize } from "../../i18n/server";
type Address = ReturnType<typeof ipaddr.process>;
type Cidr = ReturnType<typeof ipaddr.parseCIDR>;
export interface ClientIdentity {
  address: string;
  local: boolean;
}
export class ClientNetwork {
  private readonly ranges: { proxy: Cidr[] };
  constructor(trustedProxies: string[]) {
    this.ranges = { proxy: trustedProxies.map((cidr) => ipaddr.parseCIDR(cidr)) };
  }
  identify(remoteAddress: string | undefined, forwardedFor: string | undefined): ClientIdentity {
    const remote = parseAddress(remoteAddress),
      address = this.forwardedAddress(remote, forwardedFor);
    return { address: address.toString(), local: isLocal(address) };
  }
  private forwardedAddress(remote: Address, forwarded: string | undefined) {
    if (forwarded === undefined && remote.range() === "loopback") {
      return remote;
    }
    if (!this.matchesTrustedProxy(remote)) {
      if (forwarded !== undefined) {
        throw new Error(localize("access:network.untrustedForwardedFor"));
      }
      return remote;
    }
    if (forwarded === undefined) {
      throw new Error(localize("access:network.forwardedForMissing"));
    }
    if (!forwarded.trim()) {
      throw new Error(localize("access:network.forwardedForEmpty"));
    }
    const client = forwarded
      .split(",")
      .map((entry) => {
        const value = entry.trim();
        if (!value) {
          throw new Error(localize("access:network.forwardedForInvalid"));
        }
        return parseAddress(value);
      })
      .findLast((address) => !this.matchesTrustedProxy(address));
    if (!client) {
      throw new Error(localize("access:network.clientAddressMissingFromChain"));
    }
    return client;
  }
  private matchesTrustedProxy(address: Address) {
    return ipaddr.subnetMatch(address, this.ranges) === "proxy";
  }
}
function parseAddress(value?: string) {
  if (!value || !ipaddr.isValid(value)) {
    throw new Error(
      localize("access:network.clientAddressInvalid", {
        address: value ?? localize("errors:generic.missing"),
      }),
    );
  }
  return ipaddr.process(value);
}
function isLocal(address: Address) {
  const range = address.range();
  return (
    range === "loopback" || range === "linkLocal" || range === "private" || range === "uniqueLocal"
  );
}
