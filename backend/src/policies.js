// Public pages that Meta, Google, LinkedIn and X ask for. They need no sign-in and no scripts.
const updated = '2 January 2027'
const email = 'hello@brandsinhouse.com'
const mail = '<a href="mailto:' + email + '">' + email + '</a>'
const address = 'Brands in House, Eldeco Corporate Chamber-2, 6th Floor, Vibhuti Khand, Lucknow 226010, India'
const link = (url, text) => '<a href="' + url + '" rel="noopener noreferrer">' + text + '</a>'
const list = items => '<ul>' + items.map(item => '<li>' + item + '</li>').join('') + '</ul>'

const pages = {
  // The home page for Google's app review. It has to explain the app without a sign-in.
  about: { title: 'Brands in House CRM', label: 'About', undated: true, body: `
<p class="lead">The work app of Brands in House, a marketing agency in Lucknow, India. Our team uses it to plan, make, approve and publish content for our clients.</p>
<h2>What it does</h2>
${list([
  '<strong>Plans the work:</strong> tasks, projects and shoots, with a person and a deadline for each.',
  '<strong>Keeps finished files together:</strong> designers and editors upload pictures and videos for each client.',
  '<strong>Gets approval:</strong> a manager or an admin checks each post before it goes out.',
  '<strong>Publishes on time:</strong> approved posts go to the social media accounts that belong to the client.',
  '<strong>Keeps clients informed:</strong> each client can see their own content calendar, contract and bills.'
])}
<h2>Who can use it</h2>
<p>Our team and the clients we work for, by invitation. Clients can also connect their own accounts from a private link that we send them.</p>
<h2>How it uses Google accounts</h2>
<p>The CRM asks for Google access only when someone chooses to connect an account, on Google’s own page.</p>
${list([
  '<strong>Google Drive:</strong> an administrator of Brands in House connects our own Google account. The CRM uses it to save the files our team uploads in one folder, and to show and download those files in the CRM. It does not look through other files in that Drive.',
  '<strong>YouTube:</strong> a channel’s owner or manager connects the channel. The CRM uses this to see the channel’s name, and to upload the videos, titles, descriptions and covers chosen for it.'
])}
<p>We do not sell this information, use it for advertising, or use it to train artificial intelligence models. Access can be removed at any time in ${link('https://myaccount.google.com/connections', 'your Google Account')}. Read more in our ${link('/privacy', 'privacy policy')} and ${link('/terms', 'terms of service')}.</p>
<h2>Contact</h2>
<p>${address}<br>${mail}</p>
<p><a class="button" href="/">Sign in to the CRM</a></p>` },
  privacy: { title: 'Privacy policy', body: `
<p>Brands in House is a marketing agency in Lucknow, India. We use our own CRM to plan our clients’ work and to publish content on their social media accounts. This policy explains what the CRM collects, why, and what you can ask us to do with it.</p>
<h2>Who uses the CRM</h2>
<p>Our team and the clients we work for. It is not open to the public and it is not meant for children.</p>
<h2>What we collect</h2>
${list([
  '<strong>User details:</strong> name, email address, username, role, and a protected form of the password.',
  '<strong>Client and work details:</strong> contact and billing details, projects, tasks, invoices, and the files and descriptions prepared for publishing.',
  '<strong>Connected social media accounts:</strong> the account’s name, username, ID, profile picture address and profile link, and the access key the platform gives us. We never receive or store your social media password.',
  '<strong>Our Google Drive connection:</strong> the email address of our own Google account and the access key Google gives us.',
  '<strong>Publishing records:</strong> what was posted, where and when, the link to the post, and any error the platform reported.'
])}
<p>We do not collect private messages, follower lists or friends’ information through these connections.</p>
<h2>How we use it</h2>
${list([
  'To publish or schedule content that our team or the client has chosen, on the accounts connected for that client.',
  'To show whether each post went out.',
  'To manage projects, billing and client communication.',
  'To keep the CRM secure and working.'
])}
<p>We do not sell this information. We do not use information from connected accounts for advertising, and we do not use it to train artificial intelligence models.</p>
<h2>Connected platforms</h2>
<p>You choose which accounts to connect on the platform’s own page.</p>
${list([
  '<strong>Facebook and Instagram:</strong> we use Meta’s services to list the Pages and professional accounts you select and to publish to them. ' + link('https://www.facebook.com/privacy/policy/', 'Meta Privacy Policy') + '.',
  '<strong>YouTube:</strong> we use YouTube API Services to identify your channel and upload videos and covers. By connecting a channel you also agree to the ' + link('https://www.youtube.com/t/terms', 'YouTube Terms of Service') + ', and the ' + link('https://policies.google.com/privacy', 'Google Privacy Policy') + ' applies.',
  '<strong>Google Drive:</strong> only an administrator of Brands in House connects this, with our own Google account. Google’s permission covers that account’s Drive, but the CRM uses it only to check its own folder, save the files our team uploads there, and show or download those files. It also reads the account’s email address and storage space, to show which account is connected and whether it is full.',
  '<strong>LinkedIn:</strong> we list the company Pages you manage and publish to them. ' + link('https://www.linkedin.com/legal/privacy-policy', 'LinkedIn Privacy Policy') + '.',
  '<strong>X:</strong> we identify your profile and publish posts to it. ' + link('https://x.com/en/privacy', 'X Privacy Policy') + '.'
])}
<p>Our use of information received from Google APIs follows the ${link('https://developers.google.com/terms/api-services-user-data-policy', 'Google API Services User Data Policy')}, including the Limited Use requirements.</p>
<h2>Who can receive it</h2>
${list([
  'The platforms you connect, when we publish your content there.',
  'The companies that host our CRM, database and files, only so that they can provide those services.',
  'Authorities, when the law requires it.'
])}
<p>These companies may process information outside India.</p>
<h2>Cookies</h2>
<p>The CRM uses one sign-in cookie that keeps you signed in. When you connect an account from a link we sent, another cookie protects that sign-in for up to 15 minutes. It does not use advertising or tracking cookies.</p>
<h2>How we protect it</h2>
<p>Connections to the CRM use HTTPS. Access keys for connected accounts are stored encrypted. Each person sees only what their role allows. No system is completely secure, so tell us at once if you think an account is at risk.</p>
<h2>How long we keep it</h2>
<p>We keep a connected account’s details and access key until it is disconnected or you ask us to delete them. We keep project records while we work with a client and billing records for as long as the law requires.</p>
<h2>Your choices</h2>
<p>You can ask to see, correct or delete your information, or withdraw your permission, by writing to ${mail}. You can also disconnect an account at any time. The steps are on our ${link('/data-deletion', 'data deletion page')}.</p>
<h2>Changes</h2>
<p>If this policy changes, we will update this page and its date.</p>
<h2>Contact and complaints</h2>
<p>${address}<br>${mail}</p>` },
  terms: { title: 'Terms of service', body: `
<p>These terms apply to everyone who uses the Brands in House CRM. By using it you accept them. If we have a separate signed agreement with you, that agreement comes first where the two differ.</p>
<h2>Using the CRM</h2>
${list([
  'Only people invited by Brands in House may use it.',
  'Keep your password private and tell us if someone else may know it.',
  'Do not try to reach information that is not meant for you, disturb the service, or use it for anything unlawful.'
])}
<h2>Connecting social media accounts</h2>
${list([
  'Connect only accounts that you own or are allowed to manage.',
  'By connecting an account you allow Brands in House to publish the content that our team or you have chosen for it.',
  'You can end this permission at any time. See the ' + link('/data-deletion', 'data deletion page') + '.',
  'Each platform’s own terms also apply, including the ' + link('https://www.youtube.com/t/terms', 'YouTube Terms of Service') + ' when a YouTube channel is connected.'
])}
<h2>Content</h2>
<p>You keep the rights to content you give us. You allow us to store, prepare and publish it for the agreed work. Give us only content that you have the right to use.</p>
<h2>Availability</h2>
<p>Posting depends on services we do not control, such as social media platforms and hosting companies. A post may be late, refused or removed by a platform. We will try to fix problems, but we cannot promise that the service will never be interrupted.</p>
<h2>Ending access</h2>
<p>We may stop access that breaks these terms or puts the service at risk. You may stop using the CRM at any time.</p>
<h2>Law</h2>
<p>The laws of India apply to these terms.</p>
<h2>Contact</h2>
<p>${address}<br>${mail}</p>` },
  'data-deletion': { title: 'Delete your data', body: `
<p>You can remove the Brands in House CRM’s access to your social media accounts and ask us to delete your information.</p>
<h2>Ask us to delete your data</h2>
<ol><li>Write to ${mail} with the subject “Delete my data”.</li><li>Include your name, your business, and the username or link of each account. Never send a password.</li><li>We may ask you to confirm that the account is yours.</li><li>We will delete the connected account’s details and access key within 30 days and confirm by email.</li></ol>
<p>We may keep records that the law requires, such as invoices. Posts already published stay on the platform until you delete them there.</p>
<h2>Remove access yourself</h2>
${list([
  '<strong>Facebook and Instagram:</strong> in Facebook, open Settings &amp; privacy, then Settings, then Business integrations. Choose BIH Cliping and select Remove.',
  '<strong>YouTube and Google Drive:</strong> open ' + link('https://myaccount.google.com/connections', 'your Google Account connections') + ', choose our app and remove its access.',
  '<strong>LinkedIn:</strong> open Settings &amp; Privacy, then Data privacy, then Permitted services, and remove our app.',
  '<strong>X:</strong> open Settings, then Security and account access, then Apps and sessions, then Connected apps, and remove our app.'
])}
<p>Removing access stops new posts. Write to us as well if you want the saved details deleted.</p>
<h2>Contact</h2>
<p>${address}<br>${mail}</p>` }
}
const style = `*{box-sizing:border-box}body{margin:0;background:#f8f6f2;color:#2a1a1c;font:17px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}header,main,footer{max-width:760px;margin:0 auto;padding:0 22px}header{padding-top:32px}header img{display:block;width:190px;height:auto;border-radius:6px}main{padding-top:30px}h1{margin:0;font-size:clamp(2rem,6vw,2.7rem);line-height:1.15;letter-spacing:-.03em}h2{margin:34px 0 8px;font-size:1.22rem}.date{margin:8px 0 24px;color:#706260;font-size:.93rem}.lead{margin:14px 0 0;font-size:1.15rem}li+li{margin-top:7px}ul,ol{padding-left:23px}a{color:#a63d16;overflow-wrap:anywhere}.button{display:inline-block;padding:13px 24px;border-radius:10px;background:#a63d16;color:#fff;font-weight:650;text-decoration:none}.choice{display:grid;width:100%;margin:10px 0;padding:14px 18px;border:1px solid #dccfc7;border-radius:12px;background:#fff;color:inherit;font:inherit;text-align:left;cursor:pointer}.choice:hover{border-color:#a63d16}.choice span{color:#706260;font-size:.9rem}footer{display:flex;flex-wrap:wrap;gap:8px 22px;margin-top:44px;padding-top:20px;padding-bottom:44px;border-top:1px solid #e5dbd4;font-size:.93rem}`
export const publicPage = ({ title, body, date }) => `<!doctype html><html lang="en-IN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title.startsWith('Brands in House') ? title : title + ' | Brands in House'}</title><link rel="icon" href="/favicon.svg"><style>${style}</style></head><body><header><img src="/brands-in-house.webp" alt="Brands in House"></header><main><h1>${title}</h1>${date ? '<p class="date">Last updated ' + date + '</p>' : ''}${body}</main><footer>${Object.entries(pages).map(([path, entry]) => '<a href="/' + path + '">' + (entry.label || entry.title) + '</a>').join('')}</footer></body></html>`

export function mountPolicies(app) {
  for (const [path, entry] of Object.entries(pages)) {
    const html = publicPage({ ...entry, date: entry.undated ? '' : updated })
    app.get('/' + path, (_req, res) => { res.set('Cache-Control', 'public, max-age=300').type('html').send(html) })
  }
}
