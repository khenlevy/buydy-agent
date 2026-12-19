/**
 * Broker port implemented by PaperBrokerAdapter now and @buydy/se-ibkr later.
 *
 * @typedef {Object} BrokerAdapter
 * @property {string} kind
 * @property {() => Promise<object>} getAccountSummary
 * @property {() => Promise<object[]>} getPositions
 * @property {() => Promise<object[]>} [listOpenOrders]
 * @property {(buydySymbol: string, extras?: object) => Promise<object>} resolveInstrumentConid
 * @property {(order: object) => Promise<object>} previewOrder
 * @property {(order: object) => Promise<object>} placeOrder
 */

export const BROKER_ADAPTER_METHODS = Object.freeze([
  "getAccountSummary",
  "getPositions",
  "listOpenOrders",
  "resolveInstrumentConid",
  "previewOrder",
  "placeOrder",
]);
