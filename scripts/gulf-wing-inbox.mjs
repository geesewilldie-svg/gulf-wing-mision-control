import {readGulfWingInbox} from '../lib/server/gulf-wing-integration.ts';

const args = process.argv.slice(2);
const usage = 'Usage: node scripts/gulf-wing-inbox.mjs [--event-id EVENT_ID]';
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (args.length && (args.length !== 2 || args[0] !== '--event-id' || !/^[A-Za-z0-9_-]{1,120}$/.test(args[1]))) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(readGulfWingInbox({eventId: args[1]}), null, 2));
  } catch {
    console.error('The Gulf Wing inbox could not be read. Check local integration configuration.');
    process.exitCode = 1;
  }
}
