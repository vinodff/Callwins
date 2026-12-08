import {ApiError} from "../lib/domain";
import {localInboundBinding, localInboundReady, localUpdate, localWorkspace} from "../lib/local";
import {remoteMode} from "../lib/remote";
import {createInboundStore, hostedInboundBackend} from "./inbound-repository";

export {inboundDestinationFor, type InboundShop, type InboundRequestInput} from "./inbound-repository";

const localBackend:typeof hostedInboundBackend={
  async binding(key,initial) { return localInboundBinding(key,initial); },
  async shop(owner) {
    try { return localWorkspace(owner).shop; }
    catch (error) { if (error instanceof ApiError && error.status===404) return undefined; throw error; }
  },
  async update(owner,apply) { return localUpdate(owner,apply); },
  async ready() { localInboundReady(); return true; },
};

const localStore=createInboundStore(localBackend);
const hostedStore=createInboundStore(hostedInboundBackend);
const store=()=>remoteMode() ? hostedStore : localStore;
export const getInboundShop:typeof hostedStore.getInboundShop=(destination,callId)=>store().getInboundShop(destination,callId);
export const findBoundInboundShop:typeof hostedStore.findBoundInboundShop=callId=>store().findBoundInboundShop(callId);
export const saveInboundRequest:typeof hostedStore.saveInboundRequest=input=>store().saveInboundRequest(input);
export async function inboundStorageReady() {
  try { return await (remoteMode() ? hostedInboundBackend : localBackend).ready(); }
  catch { return false; }
}
