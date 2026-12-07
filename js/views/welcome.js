// First-run screen, shown only on a device with no data that has never synced.
// "Start fresh" creates a generic starter setup; "Sign in" pulls an existing account's data from sync.
import { h } from '../util.js';
import { formData } from '../ui.js';
import { ACCOUNT_CHOICES, install } from '../defaults.js';
import { authMessage } from './more.js';

export function welcome(sync) {
  return new Promise((done) => {
    const main = document.getElementById('main');
    document.getElementById('fab').hidden = true;
    main.innerHTML = h`<div class="welcome stack">
      <h1>Welcome to Finance Hub</h1>
      <p class="muted">Budget, savings goals, investments and net worth in one place. Your data is kept on this device, and in your own private sync account if you make one.</p>
      <form class="card stack" id="w-new">
        <h2>New here? Start fresh</h2>
        <p class="small muted">Pick the accounts you have. You can rename them, add more and set budgets afterwards.</p>
        <div class="w-accts">${ACCOUNT_CHOICES.map((a) => h`<label class="check"><input type="checkbox" name="acct" value="${a.key}" ${a.on ? 'checked' : ''}> ${a.name}</label>`)}</div>
        <button class="primary" type="submit">Start</button>
      </form>
      <form class="card stack" id="w-old">
        <h2>Already use Finance Hub?</h2>
        <p class="small muted">Sign in to bring your data to this device.</p>
        <label>Email<input type="email" name="email" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
        <p class="form-error" id="w-err"></p>
        <button type="submit">Sign in</button>
      </form>
    </div>`.__raw;
    const finish = () => { document.getElementById('fab').hidden = false; done(); };
    main.querySelector('#w-new').onsubmit = (e) => {
      e.preventDefault();
      install([...main.querySelectorAll('input[name=acct]:checked')].map((x) => x.value));
      localStorage.setItem('welcome-tip', '1');
      finish();
    };
    main.querySelector('#w-old').onsubmit = async (e) => {
      e.preventDefault();
      const d = formData(e.target), btn = e.target.querySelector('button'), err = main.querySelector('#w-err');
      btn.disabled = true; err.textContent = '';
      try { await sync.signIn(d.email.trim().toLowerCase(), d.password, false); finish(); } // sync then downloads this account's data
      catch (x) { err.textContent = authMessage(x); btn.disabled = false; }
    };
  });
}
