// As register-server-hooks.mjs, and the "stripe" package is the fake in fake-stripe-sdk.mjs.
import { register } from "node:module";
register("./server-hooks.mjs", import.meta.url, { data: { fakeStripeSdk: true } });
