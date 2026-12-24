# Bloomit

<img src="frontend/public/app_example.png" width="600" />

A motivational coding habit visualizer that tracks your GitHub commit activity and renders it as a growing fractal tree. Inspired by [Forest](https://www.forestapp.cc/).

Sign in with GitHub to grow your own tree, or search for any GitHub user to see theirs without signing in. The more consistently you code, the more the tree grows. Built with a React + p5.js frontend and a Flask backend that aggregates GitHub API data.

## Features

- **A tree from your activity:** it grows with each active day in the last 30 days, and every active day gets a glowing leaf. Select a leaf to see that day's commits, or regroup the leaves by repository.
- **Streaks:** see your current and best streaks, and your progress towards the next milestone.
- **Contributions at a glance:** switch between the last 7 and 30 days, with busier days in stronger shades.
- **Searchable activity:** find commits by message, date or repository.
- **Manual check-ins:** when signed in, log coding that GitHub can't see. Check-ins are saved only in your browser.
- **A sky that follows the day:** dawn, day, dusk and night are estimated from your date and time zone, without asking for your location.

## Getting Started

These instructions will give you a copy of the project up and running on
your local machine for development and testing purposes. See deployment
for notes on deploying the project on a live system.

### Prerequisites

- Node.js 20.19+ or 22.12+ (running the frontend tests needs 22.18+)
- Python 3.10+
- A GitHub OAuth App ([create one here](https://github.com/settings/developers))

### Installing

**1. Clone the repo**
```bash
git clone https://github.com/NicholasSobolev/bloomit.git
cd bloomit
```

**2. Set up the backend**
```bash
cd backend
pip install -r requirements.txt
```

Create `backend/.env` with these settings.

```dotenv
GITHUB_CLIENT_ID=your_client_id
GITHUB_CLIENT_SECRET=your_client_secret
GITHUB_PUBLIC_TOKEN=your_public_read_token
GITHUB_REDIRECT_URI=http://localhost:5173/
FLASK_DEBUG=0
```

GitHub sign-in requests `read:user` so the contribution calendar can include private activity. Reconnect older sessions to grant this scope. GitHub may still withhold contribution types. Bloomit counts those days and contributions without guessing which were commits.

For signed-out GraphQL lookups, set `GITHUB_PUBLIC_TOKEN` to a fine-grained personal access token with public repositories (read-only) and no additional permissions. Keep it in the backend environment only. Without it, signed-out profiles use the public calendar and may lack historical records and commit totals.

Set the GitHub OAuth app callback URL to match `GITHUB_REDIRECT_URI`. The default is `http://localhost:5173/`. Open Bloomit on that same origin so the browser can verify the login state. The frontend reads the redirect URI from GET `/auth/config`. Keep the client secret on the backend. Debug mode is off by default.

Run the Flask server:
```bash
flask run
```

**3. Set up the frontend**

Create `frontend/.env` with these settings.

```dotenv
VITE_GITHUB_CLIENT_ID=your_client_id
VITE_API_BASE_URL=http://localhost:5000
```

Use the same site for the frontend and API so the browser can send the HttpOnly session cookie. For local development, the frontend maps a 127.0.0.1 API URL to localhost when opened on localhost. Use HTTPS for both services outside local development. Flask allows credentialed browser requests from the callback origin only.

Restart Flask after backend changes and restart Vite or rebuild after changing frontend settings.

From the project root, run the frontend.

```bash
cd frontend
npm install
npm run dev
```

The app will be available at `http://localhost:5173`.

## Deployment

The `Dockerfile` builds one container that serves both the frontend and the API, so the login cookie works on any host without a separate API domain.

1. Create a second GitHub OAuth App for production. Set its callback URL to your live address, such as `https://bloomit.example/`.
2. Build with the production client ID. It becomes part of the page, so changing it needs a rebuild.

   ```bash
   docker build --build-arg VITE_GITHUB_CLIENT_ID=your_client_id -t bloomit .
   ```

3. Set these on the host, never in the image.

   | Variable | Value |
   | --- | --- |
   | `GITHUB_CLIENT_ID` | Production client ID |
   | `GITHUB_CLIENT_SECRET` | Production client secret |
   | `GITHUB_PUBLIC_TOKEN` | Public read-only token |
   | `GITHUB_REDIRECT_URI` | The same address as the callback URL, with HTTPS |
   | `TRUSTED_PROXY_HOPS` | How many proxies your host puts in front of the container, often `1` |
   | `PORT` | Set by most hosts. Defaults to `8000` |

Run one instance only. Cached activity and rate limits live in memory and are not shared between instances.

Set `TRUSTED_PROXY_HOPS` carefully. Too low, and all visitors share one rate limit. Too high, and visitors can fake their address to avoid it.

## Running Tests

The frontend tests import TypeScript directly, so they need Node.js 22.18 or newer.

```bash
# Backend, from the project root
cd backend
python -m unittest

# Frontend, from the project root
cd frontend
npm test
```

GitHub Actions runs both suites, plus the frontend lint and build, on every pull request and push to `main`.

## Built With

- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [p5.js](https://p5js.org/) — generative fractal tree rendering
- [Chakra UI](https://chakra-ui.com/) — component library
- [Tailwind CSS](https://tailwindcss.com/) — utility styling
- [Axios](https://axios-http.com/) — HTTP client
- [Vite](https://vite.dev/) — build tool
- [Flask](https://flask.palletsprojects.com/) — Python backend
- [GitHub OAuth API](https://docs.github.com/en/apps/oauth-apps) — authentication and commit data
