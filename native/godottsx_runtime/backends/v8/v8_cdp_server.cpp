#include "v8_cdp_server.h"

#if defined(GODOTTSX_WITH_V8) && !GODOTTSX_SHIPPING

#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/stream_peer_tcp.hpp>
#include <godot_cpp/classes/tcp_server.hpp>
#include <godot_cpp/classes/time.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>

#include <algorithm>
#include <array>
#include <cctype>
#include <cstdio>
#include <cstring>

namespace godot {

namespace {

constexpr const char *WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

inline uint32_t rotl32(uint32_t x, uint32_t n) {
  return (x << n) | (x >> (32U - n));
}

std::array<uint8_t, 20> sha1_digest(const uint8_t *data, size_t len) {
  std::vector<uint8_t> msg(data, data + len);
  const uint64_t bit_len = static_cast<uint64_t>(len) * 8ULL;
  msg.push_back(0x80U);
  while ((msg.size() % 64U) != 56U) {
    msg.push_back(0x00U);
  }
  for (int i = 7; i >= 0; --i) {
    msg.push_back(static_cast<uint8_t>((bit_len >> (i * 8)) & 0xFFU));
  }

  uint32_t h0 = 0x67452301U;
  uint32_t h1 = 0xEFCDAB89U;
  uint32_t h2 = 0x98BADCFEU;
  uint32_t h3 = 0x10325476U;
  uint32_t h4 = 0xC3D2E1F0U;

  for (size_t offset = 0; offset < msg.size(); offset += 64U) {
    uint32_t w[80];
    for (int i = 0; i < 16; ++i) {
      const size_t p = offset + static_cast<size_t>(i) * 4U;
      w[i] = (static_cast<uint32_t>(msg[p]) << 24) |
          (static_cast<uint32_t>(msg[p + 1]) << 16) |
          (static_cast<uint32_t>(msg[p + 2]) << 8) |
          static_cast<uint32_t>(msg[p + 3]);
    }
    for (int i = 16; i < 80; ++i) {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1U);
    }

    uint32_t a = h0;
    uint32_t b = h1;
    uint32_t c = h2;
    uint32_t d = h3;
    uint32_t e = h4;

    for (int i = 0; i < 80; ++i) {
      uint32_t f = 0;
      uint32_t k = 0;
      if (i < 20) {
        f = (b & c) | ((~b) & d);
        k = 0x5A827999U;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ED9EBA1U;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8F1BBCDCU;
      } else {
        f = b ^ c ^ d;
        k = 0xCA62C1D6U;
      }
      const uint32_t temp = rotl32(a, 5U) + f + e + k + w[i];
      e = d;
      d = c;
      c = rotl32(b, 30U);
      b = a;
      a = temp;
    }

    h0 += a;
    h1 += b;
    h2 += c;
    h3 += d;
    h4 += e;
  }

  std::array<uint8_t, 20> out{};
  const uint32_t hs[5] = { h0, h1, h2, h3, h4 };
  for (int i = 0; i < 5; ++i) {
    out[i * 4 + 0] = static_cast<uint8_t>((hs[i] >> 24) & 0xFFU);
    out[i * 4 + 1] = static_cast<uint8_t>((hs[i] >> 16) & 0xFFU);
    out[i * 4 + 2] = static_cast<uint8_t>((hs[i] >> 8) & 0xFFU);
    out[i * 4 + 3] = static_cast<uint8_t>(hs[i] & 0xFFU);
  }
  return out;
}

std::string base64_encode(const uint8_t *data, size_t len) {
  static constexpr const char *TBL =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((len + 2U) / 3U) * 4U);
  for (size_t i = 0; i < len; i += 3U) {
    const uint32_t b0 = data[i];
    const uint32_t b1 = (i + 1U < len) ? data[i + 1U] : 0U;
    const uint32_t b2 = (i + 2U < len) ? data[i + 2U] : 0U;
    const uint32_t triple = (b0 << 16) | (b1 << 8) | b2;
    out.push_back(TBL[(triple >> 18) & 0x3FU]);
    out.push_back(TBL[(triple >> 12) & 0x3FU]);
    out.push_back((i + 1U < len) ? TBL[(triple >> 6) & 0x3FU] : '=');
    out.push_back((i + 2U < len) ? TBL[triple & 0x3FU] : '=');
  }
  return out;
}

std::string ascii_lower(std::string s) {
  for (char &ch : s) {
    ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
  }
  return s;
}

std::string trim_ascii(const std::string &s) {
  size_t start = 0;
  while (start < s.size() && (s[start] == ' ' || s[start] == '\t' || s[start] == '\r' || s[start] == '\n')) {
    ++start;
  }
  size_t end = s.size();
  while (end > start && (s[end - 1] == ' ' || s[end - 1] == '\t' || s[end - 1] == '\r' || s[end - 1] == '\n')) {
    --end;
  }
  return s.substr(start, end - start);
}

std::string find_http_header(const std::string &headers_text, const std::string &target_name_lower) {
  size_t line_start = 0;
  while (line_start < headers_text.size()) {
    size_t line_end = headers_text.find('\n', line_start);
    if (line_end == std::string::npos) {
      line_end = headers_text.size();
    }
    const std::string line = trim_ascii(headers_text.substr(line_start, line_end - line_start));
    const size_t colon = line.find(':');
    if (colon != std::string::npos) {
      const std::string key = ascii_lower(trim_ascii(line.substr(0, colon)));
      if (key == target_name_lower) {
        return trim_ascii(line.substr(colon + 1));
      }
    }
    line_start = line_end + 1;
  }
  return {};
}

uint64_t current_ticks_ms() {
  Time *t = Time::get_singleton();
  return t != nullptr ? t->get_ticks_msec() : 0ULL;
}

PackedByteArray bytes_to_packed(const uint8_t *data, size_t len) {
  PackedByteArray arr;
  if (len > 0) {
    arr.resize(static_cast<int64_t>(len));
    std::memcpy(arr.ptrw(), data, len);
  }
  return arr;
}

std::string escape_json_str(const std::string &s) {
  std::string out;
  out.reserve(s.size() + 8);
  for (char ch : s) {
    switch (ch) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\b': out += "\\b"; break;
      case '\f': out += "\\f"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (static_cast<unsigned char>(ch) < 0x20U) {
          char buf[8];
          std::snprintf(buf, sizeof(buf), "\\u%04x", static_cast<unsigned int>(static_cast<unsigned char>(ch)));
          out += buf;
        } else {
          out.push_back(ch);
        }
        break;
    }
  }
  return out;
}

} // namespace

V8CdpServer::~V8CdpServer() {
  stop();
}

bool V8CdpServer::start(
    int32_t port,
    const String &host,
    MessageCallback on_message,
    ClientConnectedCallback on_client_connected,
    ClientDisconnectedCallback on_client_disconnected) {
  stop();
  bind_host = host.is_empty() ? String("127.0.0.1") : host;
  message_callback = std::move(on_message);
  client_connected_callback = std::move(on_client_connected);
  client_disconnected_callback = std::move(on_client_disconnected);

  if (port < 0 || port > 65535) {
    return false;
  }

  server.instantiate();
  const Error err = server->listen(static_cast<uint16_t>(port), bind_host);
  if (err != OK) {
    server.unref();
    listening = false;
    bound_port = 0;
    return false;
  }

  listening = true;
  bound_port = server->get_local_port();
  return true;
}

void V8CdpServer::stop() {
  close_ws_client();
  for (PendingHttpClient &pending : http_clients) {
    if (pending.peer.is_valid()) {
      pending.peer->disconnect_from_host();
    }
  }
  http_clients.clear();
  if (server.is_valid()) {
    server->stop();
    server.unref();
  }
  listening = false;
  bound_port = 0;
  message_callback = nullptr;
  client_connected_callback = nullptr;
  client_disconnected_callback = nullptr;
}

void V8CdpServer::close_ws_client() {
  const bool was_connected = ws_client.is_valid();
  if (was_connected) {
    ws_client->disconnect_from_host();
    ws_client.unref();
  }
  ws_recv_buffer.clear();
  ws_fragment_buffer.clear();
  ws_fragment_active = false;
  ws_fragment_opcode = 0;
  if (was_connected && client_disconnected_callback) {
    client_disconnected_callback();
  }
}

void V8CdpServer::poll() {
  if (!listening || !server.is_valid()) {
    return;
  }
  accept_pending_connections();
  poll_http_clients();
  poll_ws_client();
}

void V8CdpServer::accept_pending_connections() {
  int guard = 0;
  while (server.is_valid() && server->is_connection_available() && guard++ < 16) {
    Ref<StreamPeerTCP> peer = server->take_connection();
    if (peer.is_valid()) {
      peer->set_no_delay(true);
      PendingHttpClient pending;
      pending.peer = peer;
      pending.connected_at_msec = current_ticks_ms();
      http_clients.push_back(std::move(pending));
    }
  }
}

void V8CdpServer::poll_http_clients() {
  const uint64_t now = current_ticks_ms();
  size_t i = 0;
  while (i < http_clients.size()) {
    PendingHttpClient &client = http_clients[i];
    if (!client.peer.is_valid()) {
      http_clients.erase(http_clients.begin() + static_cast<ptrdiff_t>(i));
      continue;
    }
    client.peer->poll();
    const StreamPeerSocket::Status st = client.peer->get_status();
    if (st == StreamPeerSocket::STATUS_ERROR || st == StreamPeerSocket::STATUS_NONE) {
      http_clients.erase(http_clients.begin() + static_cast<ptrdiff_t>(i));
      continue;
    }

    const int32_t avail = client.peer->get_available_bytes();
    if (avail > 0) {
      const int32_t to_read = std::min<int32_t>(avail, 65536);
      Array res = client.peer->get_data(to_read);
      if (res.size() >= 2 && int32_t(res[0]) == OK) {
        PackedByteArray bytes = res[1];
        if (bytes.size() > 0) {
          client.buffer.append(reinterpret_cast<const char *>(bytes.ptr()), static_cast<size_t>(bytes.size()));
        }
      }
    }

    const size_t header_end = client.buffer.find("\r\n\r\n");
    if (header_end != std::string::npos) {
      Ref<StreamPeerTCP> peer = client.peer;
      std::string req = client.buffer.substr(0, header_end + 4U);
      http_clients.erase(http_clients.begin() + static_cast<ptrdiff_t>(i));
      handle_http_request(peer, req);
      continue;
    }

    if (client.buffer.size() > 32768U || (now > client.connected_at_msec && now - client.connected_at_msec > 5000ULL)) {
      client.peer->disconnect_from_host();
      http_clients.erase(http_clients.begin() + static_cast<ptrdiff_t>(i));
      continue;
    }
    ++i;
  }
}

void V8CdpServer::handle_http_request(const Ref<StreamPeerTCP> &peer, const std::string &request_text) {
  if (!peer.is_valid()) {
    return;
  }
  const size_t first_line_end = request_text.find("\r\n");
  const std::string request_line = first_line_end == std::string::npos
      ? request_text
      : request_text.substr(0, first_line_end);

  const size_t sp1 = request_line.find(' ');
  const size_t sp2 = sp1 == std::string::npos ? std::string::npos : request_line.find(' ', sp1 + 1);
  if (sp1 == std::string::npos || sp2 == std::string::npos) {
    send_http_text_response(peer, 400, "Bad Request", "Bad Request\n");
    peer->disconnect_from_host();
    return;
  }

  const std::string method = request_line.substr(0, sp1);
  std::string path = request_line.substr(sp1 + 1, sp2 - sp1 - 1);
  const size_t query_pos = path.find('?');
  if (query_pos != std::string::npos) {
    path = path.substr(0, query_pos);
  }

  const std::string headers_body = first_line_end == std::string::npos ? "" : request_text.substr(first_line_end + 2);
  const std::string upgrade = ascii_lower(find_http_header(headers_body, "upgrade"));
  const std::string ws_key = find_http_header(headers_body, "sec-websocket-key");
  const std::string host_header = find_http_header(headers_body, "host");

  if (upgrade == "websocket" && !ws_key.empty() && (path == "/godottsx" || path == "/" || path == "/ws")) {
    const std::string accept_src = ws_key + WS_GUID;
    const auto digest = sha1_digest(reinterpret_cast<const uint8_t *>(accept_src.data()), accept_src.size());
    const std::string accept_val = base64_encode(digest.data(), digest.size());

    std::string response;
    response += "HTTP/1.1 101 Switching Protocols\r\n";
    response += "Upgrade: websocket\r\n";
    response += "Connection: Upgrade\r\n";
    response += "Sec-WebSocket-Accept: " + accept_val + "\r\n";
    response += "\r\n";

    close_ws_client();
    const PackedByteArray out_bytes = bytes_to_packed(
        reinterpret_cast<const uint8_t *>(response.data()), response.size());
    if (peer->put_data(out_bytes) != OK) {
      peer->disconnect_from_host();
      return;
    }
    ws_client = peer;
    if (client_connected_callback) {
      client_connected_callback();
    }
    return;
  }

  if (method == "GET" && (path == "/json" || path == "/json/list")) {
    const std::string host_str = !host_header.empty()
        ? host_header
        : (std::string(bind_host.utf8().get_data()) + ":" + std::to_string(bound_port));
    const std::string ws_url = "ws://" + host_str + "/godottsx";
    const std::string frontend_url =
        "devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=" + host_str + "/godottsx";
    const std::string body =
        "[{\n"
        "  \"description\": \"Godot GodotTSX V8 Runtime\",\n"
        "  \"devtoolsFrontendUrl\": \"" + escape_json_str(frontend_url) + "\",\n"
        "  \"id\": \"godottsx-v8-1\",\n"
        "  \"title\": \"GodotTSX V8 Runtime\",\n"
        "  \"type\": \"node\",\n"
        "  \"url\": \"godottsx://v8\",\n"
        "  \"webSocketDebuggerUrl\": \"" + escape_json_str(ws_url) + "\"\n"
        "}]\n";
    send_http_json_response(peer, 200, body);
    peer->disconnect_from_host();
    return;
  }

  if (method == "GET" && path == "/json/version") {
    const std::string body =
        "{\n"
        "  \"Browser\": \"GodotTSX-V8/13.6\",\n"
        "  \"Protocol-Version\": \"1.3\",\n"
        "  \"User-Agent\": \"GodotTSX\",\n"
        "  \"V8-Version\": \"13.6.233.17\"\n"
        "}\n";
    send_http_json_response(peer, 200, body);
    peer->disconnect_from_host();
    return;
  }

  send_http_text_response(peer, 404, "Not Found", "Not Found\n");
  peer->disconnect_from_host();
}

void V8CdpServer::send_http_json_response(const Ref<StreamPeerTCP> &peer, int status_code, const std::string &json_body) {
  std::string header;
  header += "HTTP/1.1 " + std::to_string(status_code) + " OK\r\n";
  header += "Content-Type: application/json; charset=utf-8\r\n";
  header += "Cache-Control: no-cache\r\n";
  header += "Content-Length: " + std::to_string(json_body.size()) + "\r\n";
  header += "Connection: close\r\n";
  header += "\r\n";
  header += json_body;
  peer->put_data(bytes_to_packed(reinterpret_cast<const uint8_t *>(header.data()), header.size()));
}

void V8CdpServer::send_http_text_response(
    const Ref<StreamPeerTCP> &peer,
    int status_code,
    const char *reason,
    const std::string &body) {
  std::string header;
  header += "HTTP/1.1 " + std::to_string(status_code) + " " + reason + "\r\n";
  header += "Content-Type: text/plain; charset=utf-8\r\n";
  header += "Content-Length: " + std::to_string(body.size()) + "\r\n";
  header += "Connection: close\r\n";
  header += "\r\n";
  header += body;
  peer->put_data(bytes_to_packed(reinterpret_cast<const uint8_t *>(header.data()), header.size()));
}

void V8CdpServer::poll_ws_client() {
  if (!ws_client.is_valid()) {
    return;
  }
  ws_client->poll();
  const StreamPeerSocket::Status st = ws_client->get_status();
  if (st != StreamPeerSocket::STATUS_CONNECTED && st != StreamPeerSocket::STATUS_CONNECTING) {
    close_ws_client();
    return;
  }

  const int32_t avail = ws_client->get_available_bytes();
  if (avail > 0) {
    const int32_t chunk = std::min<int32_t>(avail, 1048576);
    Array res = ws_client->get_data(chunk);
    if (res.size() >= 2 && int32_t(res[0]) == OK) {
      PackedByteArray bytes = res[1];
      if (bytes.size() > 0) {
        const size_t prev = ws_recv_buffer.size();
        ws_recv_buffer.resize(prev + static_cast<size_t>(bytes.size()));
        std::memcpy(ws_recv_buffer.data() + prev, bytes.ptr(), static_cast<size_t>(bytes.size()));
      }
    }
  }

  while (ws_client.is_valid() && ws_recv_buffer.size() >= 2U) {
    const uint8_t b0 = ws_recv_buffer[0];
    const uint8_t b1 = ws_recv_buffer[1];
    const bool fin = (b0 & 0x80U) != 0U;
    const uint8_t opcode = b0 & 0x0FU;
    const bool masked = (b1 & 0x80U) != 0U;
    uint64_t payload_len = b1 & 0x7FU;
    size_t offset = 2U;

    if (payload_len == 126U) {
      if (ws_recv_buffer.size() < offset + 2U) break;
      payload_len = (static_cast<uint64_t>(ws_recv_buffer[offset]) << 8) |
          static_cast<uint64_t>(ws_recv_buffer[offset + 1]);
      offset += 2U;
    } else if (payload_len == 127U) {
      if (ws_recv_buffer.size() < offset + 8U) break;
      payload_len = 0ULL;
      for (int k = 0; k < 8; ++k) {
        payload_len = (payload_len << 8) | static_cast<uint64_t>(ws_recv_buffer[offset + static_cast<size_t>(k)]);
      }
      offset += 8U;
    }

    if (payload_len > 16ULL * 1024ULL * 1024ULL) {
      close_ws_client();
      return;
    }

    uint8_t mask_key[4] = { 0, 0, 0, 0 };
    if (masked) {
      if (ws_recv_buffer.size() < offset + 4U) break;
      std::memcpy(mask_key, ws_recv_buffer.data() + offset, 4U);
      offset += 4U;
    }

    if (ws_recv_buffer.size() < offset + static_cast<size_t>(payload_len)) {
      break;
    }

    std::vector<uint8_t> payload(static_cast<size_t>(payload_len));
    if (payload_len > 0) {
      std::memcpy(payload.data(), ws_recv_buffer.data() + offset, static_cast<size_t>(payload_len));
      if (masked) {
        for (size_t k = 0; k < payload.size(); ++k) {
          payload[k] ^= mask_key[k & 3U];
        }
      }
    }

    ws_recv_buffer.erase(
        ws_recv_buffer.begin(),
        ws_recv_buffer.begin() + static_cast<ptrdiff_t>(offset + static_cast<size_t>(payload_len)));

    if (opcode == 0x8U) { // Close
      send_ws_frame(0x8U, nullptr, 0U);
      close_ws_client();
      return;
    }
    if (opcode == 0x9U) { // Ping -> Pong
      send_ws_frame(0xAU, payload.data(), payload.size());
      continue;
    }
    if (opcode == 0xAU) { // Pong
      continue;
    }

    if (opcode == 0x1U || opcode == 0x2U) {
      if (!fin) {
        ws_fragment_buffer = std::move(payload);
        ws_fragment_active = true;
        ws_fragment_opcode = opcode;
        continue;
      }
      if (opcode == 0x1U && message_callback) {
        messages_received += 1;
        message_callback(std::string(reinterpret_cast<const char *>(payload.data()), payload.size()));
      }
    } else if (opcode == 0x0U && ws_fragment_active) {
      const size_t prev = ws_fragment_buffer.size();
      ws_fragment_buffer.resize(prev + payload.size());
      if (!payload.empty()) {
        std::memcpy(ws_fragment_buffer.data() + prev, payload.data(), payload.size());
      }
      if (fin) {
        if (ws_fragment_opcode == 0x1U && message_callback) {
          messages_received += 1;
          message_callback(std::string(
              reinterpret_cast<const char *>(ws_fragment_buffer.data()),
              ws_fragment_buffer.size()));
        }
        ws_fragment_buffer.clear();
        ws_fragment_active = false;
        ws_fragment_opcode = 0;
      }
    }
  }
}

void V8CdpServer::send_text(const std::string &utf8_text) {
  if (!ws_client.is_valid()) {
    return;
  }
  send_ws_frame(0x1U, reinterpret_cast<const uint8_t *>(utf8_text.data()), utf8_text.size());
  messages_sent += 1;
}

void V8CdpServer::send_ws_frame(uint8_t opcode, const uint8_t *payload, size_t length) {
  if (!ws_client.is_valid()) {
    return;
  }
  ws_client->poll();
  if (ws_client->get_status() != StreamPeerSocket::STATUS_CONNECTED) {
    close_ws_client();
    return;
  }

  std::vector<uint8_t> frame;
  frame.reserve(length + 10U);
  frame.push_back(static_cast<uint8_t>(0x80U | (opcode & 0x0FU)));
  if (length <= 125U) {
    frame.push_back(static_cast<uint8_t>(length));
  } else if (length <= 65535U) {
    frame.push_back(126U);
    frame.push_back(static_cast<uint8_t>((length >> 8) & 0xFFU));
    frame.push_back(static_cast<uint8_t>(length & 0xFFU));
  } else {
    frame.push_back(127U);
    for (int shift = 56; shift >= 0; shift -= 8) {
      frame.push_back(static_cast<uint8_t>((static_cast<uint64_t>(length) >> shift) & 0xFFULL));
    }
  }
  if (length > 0 && payload != nullptr) {
    const size_t prev = frame.size();
    frame.resize(prev + length);
    std::memcpy(frame.data() + prev, payload, length);
  }

  if (ws_client->put_data(bytes_to_packed(frame.data(), frame.size())) != OK) {
    close_ws_client();
  }
}

Dictionary V8CdpServer::get_status() const {
  Dictionary d;
  d["listening"] = listening;
  d["host"] = bind_host;
  d["port"] = bound_port;
  d["connected"] = ws_client.is_valid();
  d["messagesReceived"] = int64_t(messages_received);
  d["messagesSent"] = int64_t(messages_sent);
  if (listening && bound_port > 0) {
    const String hp = bind_host + String(":") + String::num_int64(bound_port);
    d["wsUrl"] = String("ws://") + hp + String("/godottsx");
    d["jsonListUrl"] = String("http://") + hp + String("/json/list");
    d["devtoolsUrl"] = String("devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=") + hp + String("/godottsx");
  }
  return d;
}

} // namespace godot

#endif // defined(GODOTTSX_WITH_V8)
