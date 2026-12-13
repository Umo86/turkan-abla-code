// Stand-in for the "stripe" package (only when registered with fakeStripeSdk):
// `new Stripe(key)` returns globalThis.__fake.stripeByKey(key), so a test sees
// exactly which key every call used. Nothing reaches the network.
export default class Stripe {
  constructor(key) {
    const make = globalThis.__fake?.stripeByKey;
    if (!make) throw new Error("fake Stripe SDK: no __fake.stripeByKey");
    return make(key);
  }
  static webhooks = {
    constructEvent(payload) {
      return JSON.parse(payload);
    },
  };
}
