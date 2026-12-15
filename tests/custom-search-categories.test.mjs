import test from "node:test";
import assert from "node:assert/strict";
import { categoryName, customSearchCategories, searchCategoryOptions } from "../src/lib/searchCategories.ts";
import { publishedCategories } from "../src/lib/publicCities.ts";
import { planBusinessStep } from "../src/lib/businessOnboarding.ts";

const context = {business:{business_name:"Studio",extra:{},matching_profile:{country:"GB",services:[]}},profile:{country:"GB"},now:Date.now()};
const plan = (step, data) => planBusinessStep(step,data,false,"owner",context);

test("custom type and secondary treatment survive signup without changing the main category", () => {
  const biz = plan("business",{businessName:"Studio",businessKind:"other",businessKindOther:"Bridal studio",teamSize:"solo"});
  const offer = plan("offer",{categories:["Nails","Other"],otherCategory:" Kına   Art ",audience:"everyone"});
  assert.ok(biz.ok && offer.ok);
  const extra = {...biz.plan.extra,...offer.plan.extra};
  assert.equal(extra.primaryCategory,"Nails");
  assert.deepEqual(customSearchCategories(extra),["Kına Art","Bridal studio"]);
  assert.deepEqual(customSearchCategories({...extra,...plan("offer",{categories:["Nails"],audience:"everyone"}).plan.extra}),["Bridal studio"]);
});

test("draft, suspended, rejected and test listings cannot supply public suggestions",()=>{
  const row = { listing_status:"published", extra:{primaryCategory:"Other",otherCategory:"Henna Art"} };
  assert.deepEqual(publishedCategories([row],true),["Henna Art"]);
  for(const hidden of [{listing_status:"draft"},{trust_state:"suspended"},{trust_state:"rejected"},{extra:{...row.extra,isTestAccount:true}}])
    assert.deepEqual(publishedCategories([{...row,...hidden}],true),[]);
  assert.deepEqual(customSearchCategories({businessKind:"other",businessKindOther:"Old description"}),[]);
});
test("custom search options ignore duplicates, reserved names and contact details",()=>{
  const options = searchCategoryOptions(["Kına Art","kina art","NAILS","Other","All"]);
  assert.equal(options.filter(s=>s==="Kına Art"||s==="kina art").length,1);
  assert.deepEqual(options.filter(s=>s.toLowerCase()==="nails"),["Nails"]);
  for(const name of ["Other","All","email@example.test","https://example.test","a","07700 900123","123"]) assert.equal(categoryName(name),"");
});
