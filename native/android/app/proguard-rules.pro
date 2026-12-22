# ML Kit creates its component registrars by name; without this rule the shrinker drops their
# constructors and translation fails in release builds only.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }

# Readable stack traces.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
