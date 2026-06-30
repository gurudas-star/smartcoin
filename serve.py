# serve.py - Smartcoin BOT Dashboard Local Server Utility
import http.server
import socketserver
import webbrowser
import threading
import time
import sys

DEFAULT_PORT = 8080

class DashboardHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    """Custom request handler to disable caching for development convenience"""
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()

def run_server(port):
    """Starts the HTTP server on the given port"""
    handler = DashboardHTTPRequestHandler
    
    # Allow address reuse to prevent socket errors on rapid restarts
    socketserver.TCPServer.allow_reuse_address = True
    
    while port < 65535:
        try:
            with socketserver.TCPServer(("", port), handler) as httpd:
                print("\n=======================================================")
                print(f"  Smartcoin BOT Dashboard Server is Running!")
                print(f"  Local Address: http://localhost:{port}/index.html")
                print("=======================================================\n")
                print("Press Ctrl+C to terminate the server.\n")
                
                # Open browser asynchronously once server is up
                url = f"http://localhost:{port}/index.html"
                threading.Thread(target=lambda: (time.sleep(0.5), webbrowser.open(url))).start()
                
                httpd.serve_forever()
        except OSError as e:
            if e.errno == 98 or e.errno == 10048: # Address already in use
                print(f"Port {port} is occupied. Attempting next port...")
                port += 1
            else:
                print(f"Server error: {e}")
                sys.exit(1)
        except KeyboardInterrupt:
            print("\nShutting down server...")
            sys.exit(0)

if __name__ == "__main__":
    print("Initializing server configurations...")
    run_server(DEFAULT_PORT)
