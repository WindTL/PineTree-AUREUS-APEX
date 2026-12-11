import {createAlertMailer, smtpSettings} from '../lib/alert-mail.mjs';
import {priceAlertDirectory, priceAlertRule, readPriceAlerts, removePriceAlert, savePriceAlert} from '../lib/price-alerts.mjs';

const [action = 'help', symbol, threshold] = process.argv.slice(2);
const directory = priceAlertDirectory();

try {
  switch (action) {
    case 'add': {
      const rule = await savePriceAlert(directory,priceAlertRule(symbol,threshold));
      console.log(rule.symbol+' · alert above +'+rule.threshold+'% during the regular session.');
      break;
    }
    case 'remove':
      await removePriceAlert(directory,symbol);
      console.log('Rule removed.');
      break;
    case 'list': {
      const rules = await readPriceAlerts(directory);
      console.log(rules.map(rule=>rule.symbol+' > '+rule.threshold+'%').join('\n') || 'No rules configured.');
      break;
    }
    case 'verify':
    case 'test-mail': {
      const config = smtpSettings(process.env);
      if (!config) throw Error('Set the SMTP fields in your local .env first.');
      const mailer = await createAlertMailer(config);
      try {
        if (action==='test-mail') await mailer.test();
        else await mailer.verify();
      } catch {
        throw Error('The SMTP operation failed. Check the mail provider, port and app credential.');
      }
      console.log(action==='test-mail'?'Test email accepted by the SMTP server.':'SMTP connection and sign-in verified.');
      break;
    }
    default:
      console.log([
        'npm.cmd run price-alerts -- add NVDA 5',
        'npm.cmd run price-alerts -- list',
        'npm.cmd run price-alerts -- remove NVDA',
        'npm.cmd run price-alerts -- verify',
        'npm.cmd run price-alerts -- test-mail'
      ].join('\n'));
      if (action!=='help') process.exitCode = 1;
  }
} catch (error) {
  console.error(error.code ? 'The local reminder settings or email dependency is unavailable.' : error.message);
  process.exitCode = 1;
}
