import test from "node:test";
import assert from "node:assert/strict";
import { businessDate, contactForName, repeatDates } from "../src/lib/ownerDiary.ts";

test("a name change replaces the complete contact, including empty fields", () => {
  const clients = [{name:"Sam",phone:"123",email:"sam@example.test"},{name:"Alex",phone:"456"}];
  const first = contactForName("Sam",clients);
  assert.deepEqual({...first,...contactForName("Alex",clients)}, {client:"Alex",phone:"456",email:""});
  assert.deepEqual(contactForName("New",clients), {client:"New",phone:"",email:""});
});
test("duplicate names never choose someone's email automatically", () => {
  const clients = [{name:"Sam",email:"a@example.test"},{name:"SAM",email:"b@example.test"}];
  assert.equal(contactForName("sam",clients).email,"");
});
test("weekly dates stay on the same weekday through clock changes and year end", () => {
  assert.deepEqual(repeatDates("2027-03-23",3),["2027-03-23","2027-03-30","2027-04-06"]);
  assert.deepEqual(repeatDates("2026-12-28",2),["2026-12-28","2027-01-04"]);
  for(const n of [0,9,1.2,NaN]) assert.deepEqual(repeatDates("2026-12-28",n),[]);
  assert.deepEqual(repeatDates("2027-02-29",2),[]);
});
test("the diary defaults to the venue's date across time zones", () => {
  const now=Date.parse("2026-12-14T22:15Z");
  assert.equal(businessDate("Europe/London",now),"2026-12-14");
  assert.equal(businessDate("Europe/Istanbul",now),"2026-12-15");
});
