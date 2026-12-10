#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>

constexpr int GODOTTSX_TYPED_MAX_ARGS = 16;
struct V8TypedObjectArena;
struct V8TypedObjectRecord { uint32_t generation = 7; bool live = true; bool refresh_ok = true; int refreshes = 0; };
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *candidate = nullptr;
  uint32_t runtime_epoch = 0, generation = 0;
};
struct ValidatedV8TypedReceiver {};
enum class V8TypedResolveRole { RECEIVER };
struct V8TypedObjectArena {
  uint32_t epoch = 3;
  bool active = true;
  bool registered_method_callback_epoch_valid(uint32_t e) const { return active && e == epoch; }
  bool resolve_record_pointer(V8TypedObjectRecord *record, uint32_t e, uint32_t g,
      ValidatedV8TypedReceiver &, V8TypedResolveRole) const {
    return registered_method_callback_epoch_valid(e) && record && record->live && record->generation == g;
  }
  bool refresh_js_owned_node_state(const V8TypedReceiverTokenSnapshot &token) {
    ++token.candidate->refreshes;
    ValidatedV8TypedReceiver receiver;
    return resolve_record_pointer(token.candidate, token.runtime_epoch, token.generation, receiver, V8TypedResolveRole::RECEIVER)
        && token.candidate->refresh_ok;
  }
};

#include "current-completion.inc"

int cases;
void check(bool value, const char *contract) {
  if (!value) { std::fprintf(stderr, "case %d: %s\n", cases, contract); std::exit(41); }
}
template<bool Owned> void exercise() {
  for (bool active : {false,true}) for (bool same_epoch : {false,true})
  for (bool receiver_live : {false,true}) for (bool same_generation : {false,true})
  for (bool receiver_ok : {false,true}) for (bool argument_live : {false,true})
  for (bool argument_ok : {false,true}) for (int shape = 0; shape < 5; ++shape) {
    ++cases;
    V8TypedObjectArena arena;
    arena.active = active;
    V8TypedObjectRecord receiver, argument;
    receiver.live = receiver_live; receiver.refresh_ok = receiver_ok;
    argument.live = argument_live; argument.refresh_ok = argument_ok;
    V8TypedReceiverTokenSnapshot token{&arena,&receiver,same_epoch ? 3u : 2u,same_generation ? 7u : 6u};
    V8TypedReceiverTokenSnapshot other{&arena,&argument,3,7};
    const bool alias = shape == 2 || shape == 4;
    const bool distinct = shape == 1 || shape == 3 || shape == 4;
    const int count = shape == 0 ? 0 : shape <= 2 ? 1 : 2;
    const std::array arguments{alias ? token : other, other};
    const bool result = refresh_v8_typed_node_tokens_after_native_call<true,Owned>(
        token, count ? arguments.data() : nullptr, count);
    const bool live_tuple = receiver_live && same_generation;
    const bool session_ok = active && same_epoch;
    const bool receiver_pass = live_tuple ? receiver_ok : Owned && !alias;
    const bool expected = session_ok && receiver_pass && (!distinct || (argument_live && argument_ok));
    check(result == expected, "result after Host refresh");
    if (session_ok && receiver_pass) {
      check(receiver.refreshes == 1, "receiver refreshed once");
      check(argument.refreshes == int(distinct), "distinct argument refreshed once");
    }
  }
}
int main() {
  exercise<false>(); exercise<true>();
  V8TypedReceiverTokenSnapshot empty;
  for (int count : {-1,1,GODOTTSX_TYPED_MAX_ARGS+1})
    check(!refresh_v8_typed_node_tokens_after_native_call<true,true>(empty,nullptr,count), "invalid frame");
  std::printf("passed %d compact completion cases\n", cases);
}
