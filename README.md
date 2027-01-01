<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

## Play in the browser

**https://tommy-sheth.github.io/hexhaven/**

Solo, bots and hotseat run entirely in the page and rebuild on every push to `main`. Online rooms need the Node server (see Playing with friends).

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/d993749a-8d6b-44e0-94b5-64b4b84d9f03

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Playing with friends

`npm install` is not needed if you use bun: `bun install`, then `bun run host`. It builds the game, serves it to your Wi-Fi and prints two addresses.

- **Around one table:** open the `/?table` address on a laptop. It shows the island and join codes; each player scans one and holds their cards on their phone.
- **Each on their own device:** open the plain address, create a room and send the invite link. Every player sees the island and only their own cards.

Phones must be able to reach the laptop (same Wi-Fi). Playing over the internet needs the same server on a public host.
