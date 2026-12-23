# Discord bot (optional)

Discord mein `/tasks`, `/today` jaisi commands. Ye alag process hai: na chalayein to baqi Task Bot par koi asar nahi. Tickets wala webhook (`DISCORD_WEBHOOK_URL`) is se alag cheez hai.

Bot aap ke PC se Discord ko khud connect karta hai, is liye public URL, port ya domain nahi chahiye. PC ya bot band ho to commands jawab nahi detin.

## 1. Application banana

1. https://discord.com/developers/applications kholein → **New Application** → naam dein.
2. **Installation** page: **Install Link** ko **None** karein. (Warna agla qadam save nahi hota.)
3. **Bot** page:
   - **Public Bot** band karein, taake koi aur isay apne server mein na daal sake.
   - **Privileged Gateway Intents** (Presence, Server Members, Message Content) teeno band rakhein. Bot ko in ki zarurat nahi.
   - **Reset Token** → token copy karein. Ye password hai: kisi ko na dein, git ya chat mein na daalein. Leak ho jaye to foran dobara **Reset Token**.

## 2. Server mein daalna

**General Information** page se **Application ID** copy karein aur is link mein lagayein:

```
https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=0
```

Link kholein, server chunein, **Authorize**. Link lagane wale ke paas server ki **Manage Server** permission honi chahiye.

- Scopes sirf do: `bot` aur `applications.commands`.
- Permissions `0`: bot sirf commands ka jawab deta hai. Administrator ya koi aur permission na dein.

## 3. Settings

Discord mein **User Settings → Advanced → Developer Mode** on karein. Phir server, user ya channel par right click → **Copy ID**.

Task Bot ke folder ki `.env` file mein:

```
DISCORD_BOT_TOKEN=token yahan
DISCORD_GUILD_ID=server ki ID
DISCORD_ALLOWED_USERS=user ID, doosri user ID
DISCORD_ALLOWED_CHANNELS=channel ID
REPORT_TIMEZONE=Asia/Karachi
```

- User **aur** channel dono list mein hon tab hi command chalti hai. Koi list khali ho to bot start hi nahi hota.
- Channel allowed ho to us ke threads (forum posts bhi) allowed hain. Category ki ID kaam nahi karti.
- `REPORT_TIMEZONE` khali ho to PC ka time zone.
- Settings badlein to bot dobara chalayein.

**Dhyan dein:** allowed user database ke **sab** projects dekh sakta hai, aur jawab channel ke sab logon ko nazar aata hai. Is liye private channel behtar hai.

## 4. Chalana

```
npm run discord-bot
```

MongoDB chal raha ho. "Discord bot chal raha hai" aaye to Discord mein `/` likh kar commands dekhein. Commands sirf `DISCORD_GUILD_ID` wale server mein banti hain. Band karne ke liye `Ctrl+C`.

## Commands

| Command | Kya dikhati hai |
|---|---|
| `/tasks` | Tasks ki list, chalte hue pehle (10 fi safha) |
| `/status` | Har project mein kitne task kis status mein |
| `/blocked` | Ruke hue tasks aur wajah |
| `/review` | Review ke intezar mein PRs |
| `/today` | Din ki report, English mein. `date` se purana din |
| `/weekly` | Hafte ki report (somwar se itwar), English mein |
| `/resume` | Task ki haalat, aur PC par agent ko kya bolna hai |

Sab mein `project` optional hai. Lambi list ke liye `page`.

`/resume` khud kuch **nahi** chalata: Discord se agent start karne ka koi tareeqa abhi nahi hai. Wo sirf wahi jumla deta hai jo aap ne apne PC par agent ko bolna hai.

## Hifazat

- Commands sirf parhti hain. Task, GitHub ya code nahi badaltin.
- Baghair ijazat wale ko chhota inkar milta hai jo sirf usay nazar aata hai. Har command aur har inkar `audit_logs` mein likha jata hai (Discord user ID ke saath).
- Jawab mein mentions band hain. Pehchane gaye secrets aur PC ke folder paths chhupa diye jate hain.

## Masla ho to

| Paigham | Hal |
|---|---|
| `DISCORD_ALLOWED_USERS khali hai` | `.env` mein kam se kam ek ID likhein |
| `DISCORD_BOT_TOKEN sahi nahi` | **Bot** page se naya token lein |
| `Bot is server mein nahi hai` | Qadam 2 wala link dobara kholein, `DISCORD_GUILD_ID` check karein |
| `Is channel mein ye command allowed nahi` | Channel ki ID `DISCORD_ALLOWED_CHANNELS` mein daalein |
| Command nazar nahi aati | Discord restart karein (`Ctrl+R`) |
| "The application did not respond" | Bot band hai, `npm run discord-bot` chalayein |
