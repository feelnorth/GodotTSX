#pragma once

#include "godottsx_build_config.h"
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
class GodotTSXImmutableTextCache final {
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
#if GODOTTSX_ENABLE_TEST_PROBES
  size_t hits = 0, misses = 0, collisions = 0, evictions = 0;
#endif
  GodotTSXImmutableTextCache() = default;
  GodotTSXImmutableTextCache(const GodotTSXImmutableTextCache &) = delete;
  GodotTSXImmutableTextCache &operator=(const GodotTSXImmutableTextCache &) = delete;

  template <typename Equal> const Text *find(int hash, Equal equal) {
    const auto range = index.equal_range(hash);
    for (auto it = range.first; it != range.second; ++it) {
      const Iterator entry = it->second;
      if (equal(entry->key)) {
        entries.splice(entries.end(), entries, entry);
#if GODOTTSX_ENABLE_TEST_PROBES
        ++hits;
#endif
        return &entry->text;
      }
#if GODOTTSX_ENABLE_TEST_PROBES
      ++collisions;
#endif
    }
#if GODOTTSX_ENABLE_TEST_PROBES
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
#if GODOTTSX_ENABLE_TEST_PROBES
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
  const Key *peek_oldest_key() const {
    return entries.empty() ? nullptr : &entries.front().key;
  }
  void peek_newest(const Key *&out_key, const Text *&out_text) const {
    if (entries.empty()) {
      out_key = nullptr;
      out_text = nullptr;
      return;
    }
    const Entry &newest = entries.back();
    out_key = &newest.key;
    out_text = &newest.text;
  }
};

} // namespace godot
