#pragma once

#include "jsbradge_build_config.h"
#include <cstddef>
#include <iterator>
#include <list>
#include <unordered_map>
#include <utility>

namespace godot {

// Owner-thread policy and independent-key creation are supplied by the V8
// caller. This table never retains a source string, Object or mutable Engine
// state. Lookup results must be copied before any reentry or insertion.
template <typename Key, typename Text, size_t Capacity>
class JsBradgeImmutableTextCache final {
  struct Entry {
    int hash;
    Key key;
    const Text text;
    Entry(int p_hash, Key &&p_key, const Text &p_text)
        : hash(p_hash), key(std::move(p_key)), text(p_text) {}
  };
  using List = std::list<Entry>;
  using Iterator = typename List::iterator;
  List entries;
  std::unordered_multimap<int, Iterator> index;

 public:
  static constexpr size_t capacity = Capacity;
  static constexpr size_t entry_bytes = sizeof(Entry);
#if JSBRADGE_ENABLE_TEST_PROBES
  size_t hits = 0, misses = 0, collisions = 0, evictions = 0;
#endif
  JsBradgeImmutableTextCache() = default;
  JsBradgeImmutableTextCache(const JsBradgeImmutableTextCache &) = delete;
  JsBradgeImmutableTextCache &operator=(const JsBradgeImmutableTextCache &) = delete;

  template <typename Equal> const Text *find(int hash, Equal equal) {
    const auto range = index.equal_range(hash);
    for (auto it = range.first; it != range.second; ++it) {
      const Iterator entry = it->second;
      if (equal(entry->key)) {
        entries.splice(entries.end(), entries, entry);
#if JSBRADGE_ENABLE_TEST_PROBES
        ++hits;
#endif
        return &entry->text;
      }
#if JSBRADGE_ENABLE_TEST_PROBES
      ++collisions;
#endif
    }
#if JSBRADGE_ENABLE_TEST_PROBES
    ++misses;
#endif
    return nullptr;
  }
  void insert(int hash, Key &&owned_key, const Text &decoded) {
    static_assert(Capacity > 0);
    if (entries.size() >= Capacity) {
      const auto oldest = entries.begin();
      const auto range = index.equal_range(oldest->hash);
      for (auto it = range.first; it != range.second; ++it) {
        if (it->second == oldest) { index.erase(it); break; }
      }
      oldest->key.Reset();
      entries.erase(oldest);
#if JSBRADGE_ENABLE_TEST_PROBES
      ++evictions;
#endif
    }
    entries.emplace_back(hash, std::move(owned_key), decoded);
    index.emplace(hash, std::prev(entries.end()));
  }
  void clear() {
    for (auto &entry : entries) entry.key.Reset();
    index.clear();
    entries.clear();
  }
  size_t size() const { return entries.size(); }
};

} // namespace godot
