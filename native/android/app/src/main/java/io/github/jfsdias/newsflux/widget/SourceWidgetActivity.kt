package io.github.jfsdias.newsflux.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.glance.appwidget.GlanceAppWidgetManager
import io.github.jfsdias.newsflux.R
import io.github.jfsdias.newsflux.core.Source
import io.github.jfsdias.newsflux.core.Store
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.text.Normalizer

/**
 * The configuration screen of the source widget: pick the one source it shows.
 * RESULT_CANCELED until a source is tapped; then the choice is saved in the
 * widget's state, the widget is updated and the result is RESULT_OK with the
 * widget id. Plain Views: activity-compose is not a dependency of this app.
 */
class SourceWidgetActivity : AppCompatActivity() {

    private var appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    private lateinit var adapter: SourceAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        appWidgetId = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (appWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        // Edge to edge: the system bars, the keyboard and the display cutout become
        // padding of the root, so the last sources stay reachable while typing.
        enableEdgeToEdge()
        setContentView(R.layout.source_widget_config)
        val root = findViewById<LinearLayout>(R.id.config_root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        val sources = Store.of(this).getSources()
        adapter = SourceAdapter(sources, currentChoice())
        val list = findViewById<ListView>(R.id.config_list)
        list.adapter = adapter
        list.setOnItemClickListener { _, _, position, _ -> choose(adapter.getItem(position)) }
        findViewById<TextView>(R.id.config_empty).visibility = if (sources.isEmpty()) View.VISIBLE else View.GONE
        findViewById<EditText>(R.id.config_search).addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                adapter.filter(s?.toString().orEmpty())
            }
        })
    }

    /** The source this widget already shows, when it was configured before. */
    private fun currentChoice(): Long = runBlocking {
        val context = applicationContext
        // An unknown widget id must not crash the exported activity.
        val glanceId = try {
            GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId)
        } catch (_: Exception) {
            return@runBlocking 0L
        }
        chosenSource(context, glanceId)?.first ?: 0L
    }

    private fun choose(source: Source) {
        val context = applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            val glanceId = try {
                GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId)
            } catch (_: Exception) {
                // The widget id is gone: finish quietly, nothing to save.
                withContext(Dispatchers.Main) { finish() }
                return@launch
            }
            chooseSource(context, glanceId, source.id, source.title)
            withContext(Dispatchers.Main) {
                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
                finish()
            }
        }
    }
}

/** The sources of the Store, filtered by an accent-insensitive search. */
private class SourceAdapter(private val all: List<Source>, private val current: Long) : BaseAdapter() {

    private var shown = all.toList()

    fun filter(query: String) {
        val q = fold(query)
        shown = if (q.isEmpty()) all else all.filter { fold(it.title).contains(q) || fold(it.category).contains(q) }
        notifyDataSetChanged()
    }

    override fun getCount(): Int = shown.size
    override fun getItem(position: Int): Source = shown[position]
    override fun getItemId(position: Int): Long = shown[position].id

    override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
        val row = (convertView ?: LayoutInflater.from(parent.context)
            .inflate(R.layout.source_widget_config_row, parent, false)) as LinearLayout
        val source = shown[position]
        row.findViewById<TextView>(R.id.row_title).text = source.title
        val category = row.findViewById<TextView>(R.id.row_category)
        category.text = source.category
        category.visibility = if (source.category.isEmpty()) View.GONE else View.VISIBLE
        val check = row.findViewById<ImageView>(R.id.row_current)
        check.visibility = if (source.id == current) View.VISIBLE else View.GONE
        check.imageTintList = ColorStateList.valueOf(ContextCompat.getColor(row.context, R.color.colorAccent))
        return row
    }

    companion object {
        /** Case and diacritics folded away, so " cafés " finds "cafe". */
        fun fold(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFD)
            .replace(Regex("\\p{Mn}+"), "")
            .lowercase()
    }
}
