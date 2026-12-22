package io.github.jfsdias.newsflux.widget

import android.app.Activity
import android.os.Bundle
import android.widget.LinearLayout
import android.widget.RadioButton
import android.view.View
import android.widget.RadioGroup
import io.github.jfsdias.newsflux.core.Store

/** Reconfigurable choice for the Essentials widget: Essentials or Latest. */
class WidgetConfigActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = Store.of(this)
        val group = RadioGroup(this).apply {
            orientation = RadioGroup.VERTICAL
            val essentials = RadioButton(this@WidgetConfigActivity).apply {
                text = "Essentials"
                id = View.generateViewId()
            }
            val latest = RadioButton(this@WidgetConfigActivity).apply {
                text = "Latest"
                id = View.generateViewId()
            }
            addView(essentials)
            addView(latest)
            check(if (store.getWidgetList() == "latest") latest.id else essentials.id)
            setOnCheckedChangeListener { _, checkedId ->
                store.saveWidgetList(if (checkedId == latest.id) "latest" else "essentials")
                Widgets.refreshAll(this@WidgetConfigActivity)
                finish()
            }
        }
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 48, 48, 48)
            addView(group)
        })
    }
}
