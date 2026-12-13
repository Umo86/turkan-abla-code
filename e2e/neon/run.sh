#!/bin/bash
# End-to-end checks for the Neon + Vercel deployment. Runs anywhere with
# Node 22+ and internet access (used from a Vercel Sandbox in London).
#
# Required env (never commit real values):
#   SITE          deployment origin, e.g. https://turkan-abla-git-...vercel.app
#   SHARE         Vercel protection-bypass share token for that deployment
#   AUTH          Neon Auth base URL of the branch under test
#   DATA_API      Neon Data API URL of the branch under test
#   DATABASE_URL  connection string of the SAME branch (reads back saved rows)
#
# Point it at a disposable Neon branch: it creates accounts, bookings,
# reviews and products, and deletes one account. Inboxes are real mail.tm
# addresses so verification and reset emails are actually delivered.
set -e
cd "$(dirname "$0")"
[ -d node_modules/playwright ] || npm i --no-save playwright@1.56.1 pg@8.16.3
node roles.mjs      # every user type over the API, with DB read-back
node browser.mjs    # the same journeys in Chromium
