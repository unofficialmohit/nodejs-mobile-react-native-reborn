# Called from C++ by name.
-keep class com.nodejsmobilereborn.NodeRuntime {
  native <methods>;
  static void onNodeMessage(java.lang.String, java.lang.String);
}
