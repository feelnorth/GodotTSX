#pragma once

#include "../../core/godottsx_build_config.h"

#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class StreamPeerTCP;
class TCPServer;

#if defined(GODOTTSX_WITH_V8)

// Lightweight local CDP HTTP (/json, /json/list, /json/version) + RFC 6455 WebSocket
// server backed by Godot TCPServer/StreamPeerTCP for VS Code & Chrome DevTools.
class V8CdpServer {
public:
  using MessageCallback = std::function<void(const std::string &utf8_json)>;
  using ClientConnectedCallback = std::function<void()>;
  using ClientDisconnectedCallback = std::function<void()>;

  V8CdpServer() = default;
  ~V8CdpServer();

  bool start(
      int32_t port,
      const String &host,
      MessageCallback on_message,
      ClientConnectedCallback on_client_connected = {},
      ClientDisconnectedCallback on_client_disconnected = {});
  void stop();
  void poll();

  bool is_listening() const noexcept { return listening; }
  bool has_ws_client() const noexcept { return ws_client.is_valid(); }
  int32_t get_bound_port() const noexcept { return bound_port; }
  String get_host() const { return bind_host; }
  Dictionary get_status() const;

  void send_text(const std::string &utf8_text);

private:
  void accept_pending_connections();
  void poll_http_clients();
  void poll_ws_client();
  void close_ws_client();
  void handle_http_request(const Ref<StreamPeerTCP> &peer, const std::string &request_text);
  void send_http_json_response(const Ref<StreamPeerTCP> &peer, int status_code, const std::string &json_body);
  void send_http_text_response(const Ref<StreamPeerTCP> &peer, int status_code, const char *reason, const std::string &body);
  void send_ws_frame(uint8_t opcode, const uint8_t *payload, size_t length);

  struct PendingHttpClient {
    Ref<StreamPeerTCP> peer;
    std::string buffer;
    uint64_t connected_at_msec = 0;
  };

  Ref<TCPServer> server;
  Ref<StreamPeerTCP> ws_client;
  std::vector<PendingHttpClient> http_clients;
  std::vector<uint8_t> ws_recv_buffer;
  std::vector<uint8_t> ws_fragment_buffer;
  bool ws_fragment_active = false;
  uint8_t ws_fragment_opcode = 0;

  MessageCallback message_callback;
  ClientConnectedCallback client_connected_callback;
  ClientDisconnectedCallback client_disconnected_callback;
  String bind_host = "127.0.0.1";
  int32_t bound_port = 0;
  bool listening = false;
  uint64_t messages_received = 0;
  uint64_t messages_sent = 0;
};

#endif // defined(GODOTTSX_WITH_V8)

} // namespace godot
