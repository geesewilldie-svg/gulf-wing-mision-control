import { pathToFileURL } from "node:url";

const phone = /^\+[1-9]\d{7,14}$/;
const account = /^AC[\da-f]{32}$/i;

function singleNumber(records, next, accepts) {
  if (!Array.isArray(records) || next) return null;
  const numbers = [...new Set(records.filter(accepts).map(item => item.phone_number))];
  return numbers.length === 1 && phone.test(numbers[0] || "") ? numbers[0] : null;
}

export async function discoverTrialNumbers(sid, token, fetcher = fetch) {
  if (!account.test(sid || "") || !/^[\da-f]{32}$/i.test(token || ""))
    throw Error("Check the Account SID and Auth Token in Twilio.");
  const base = "https://api.twilio.com/2010-04-01/Accounts/" + sid;
  const headers = { Authorization: "Basic " + Buffer.from(sid + ":" + token).toString("base64") };
  async function lookup(path) {
    const response = await fetcher(base + path, {
      headers, redirect: "error", signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 401) throw Error("Twilio rejected the Auth Token for this account.");
    if (!response.ok) return null;
    return await response.json();
  }
  const metadata = await lookup(".json");
  if (metadata?.sid !== sid || metadata.type !== "Trial" || metadata.status !== "active")
    throw Error("An active Twilio Trial account could not be confirmed. Setup remains off.");
  const [numbers, verified] = await Promise.all([
    lookup("/IncomingPhoneNumbers.json?PageSize=2"),
    lookup("/OutgoingCallerIds.json?PageSize=2"),
  ]);
  return {
    number: singleNumber(numbers?.incoming_phone_numbers, numbers?.next_page_uri, item => item?.capabilities?.voice === true),
    owner: singleNumber(verified?.outgoing_caller_ids, verified?.next_page_uri, item => !!item),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await discoverTrialNumbers(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    // PowerShell captures this local result. It is never written to a file or a log.
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
