import os

bind = f"0.0.0.0:{os.getenv('PORT', '8000')}"
# The activity cache and rate limits live in memory, so every request must reach the same process.
workers = 1
worker_class = "gthread"
threads = 16
# The container user has no home directory for the control socket, and nothing uses it.
control_socket_disable = True
