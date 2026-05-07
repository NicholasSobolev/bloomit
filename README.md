# Bloomit

<img src="frontend/public/app_example.png" width="600" />

A motivational coding habit visualizer that tracks your GitHub commit activity and renders it as a growing fractal tree. Inspired by [Forest](https://www.forestapp.cc/).

Bloomit connects to your GitHub account via OAuth and transforms your commit history into a real-time visual growing tree — the more consistently you code, the more your tree grows. Built with a React + p5.js frontend and a Flask backend that aggregates GitHub API data with caching for scalable performance.

## Getting Started

These instructions will give you a copy of the project up and running on
your local machine for development and testing purposes. See deployment
for notes on deploying the project on a live system.

### Prerequisites

- Node.js (v18+)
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

Create a `.env` file in `/backend`:
GITHUB_CLIENT_ID=your_client_id
GITHUB_CLIENT_SECRET=your_client_secret

Run the Flask server:
```bash
flask run
```

**3. Set up the frontend**
```bash
cd frontend
npm install
npm run dev
```

Create a `.env` file in `/frontend`:
VITE_GITHUB_CLIENT_ID=your_client_id
VITE_API_BASE_URL=http://127.0.0.1:5000

The app will be available at `http://localhost:5173`.

**3. Set up the frontend**
```bash
cd frontend
npm install
npm run dev
```

The app will be available at `http://localhost:5173`.

## Built With

- [React 19](https://react.dev/) + [TypeScript](https://www.typescriptlang.org/)
- [p5.js](https://p5js.org/) — generative fractal tree rendering
- [Chakra UI](https://chakra-ui.com/) — component library
- [Tailwind CSS](https://tailwindcss.com/) — utility styling
- [Motion](https://motion.dev/) — animations
- [Axios](https://axios-http.com/) — HTTP client
- [Vite](https://vite.dev/) — build tool
- [Flask](https://flask.palletsprojects.com/) — Python backend
- [GitHub OAuth API](https://docs.github.com/en/apps/oauth-apps) — authentication and commit data
