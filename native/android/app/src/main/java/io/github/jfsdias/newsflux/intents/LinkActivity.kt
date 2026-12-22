package io.github.jfsdias.newsflux.intents

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import io.github.jfsdias.newsflux.MainActivity

/**
 * Takes every link, share, shortcut, widget and notification tap, and opens the reader. The reader
 * itself always starts from a plain launch: otherwise Android would repeat the last link each time
 * it brings the reader's task back, after an update for instance.
 */
class LinkActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) LaunchRouter.handle(this, intent)
        startActivity(
            Intent(this, MainActivity::class.java)
                .setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        finish()
    }
}
