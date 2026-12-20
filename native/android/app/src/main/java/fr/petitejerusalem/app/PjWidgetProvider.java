package fr.petitejerusalem.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Common base of the nine widgets: update broadcasts, redraw alarm,
 * tap-to-open. Subclasses only provide their rendering, which also says WHEN
 * to redraw (next zman, chkia, midnight), the scheduling itself living here,
 * in one place, in onUpdate.
 *
 * The rendering receives the size of the instance: iOS picks its drawing by
 * the widget's family (small or medium), Android by the dimensions the
 * launcher gives it, and the user can change them at any time (hence
 * onAppWidgetOptionsChanged).
 */
public abstract class PjWidgetProvider extends AppWidgetProvider {

    /** Accent des payloads d'avant la couleur de thème (le bleu d'origine). */
    protected static final int FALLBACK_ACCENT = 0xFFD46D01;

    /**
     * La taille d'une instance, en points, telle que le launcher l'annonce.
     *
     * `isWide` est le pendant du format moyen d'iOS : à partir de quatre
     * colonnes, il y a la largeur d'une seconde colonne d'horaires ou d'un
     * quatrième livre. En deçà, c'est le dessin du petit format.
     */
    protected static final class Size {
        final int widthDp;
        final int heightDp;

        Size(int widthDp, int heightDp) {
            this.widthDp = widthDp;
            this.heightDp = heightDp;
        }

        boolean isWide() {
            return widthDp >= 220;
        }
    }

    /** Un rendu : les vues, et l'instant du prochain redessin (0 = aucun). */
    protected static final class Rendered {
        final android.widget.RemoteViews views;
        final long tickAt;

        Rendered(android.widget.RemoteViews views, long tickAt) {
            this.views = views;
            this.tickAt = tickAt;
        }
    }

    /** Redessine toutes les instances d'un widget (payload frais, alarme…). */
    static void requestUpdate(Context context, Class<? extends PjWidgetProvider> provider) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, provider));
        if (ids.length == 0) return;
        Intent intent = new Intent(context, provider);
        intent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
        context.sendBroadcast(intent);
    }

    /** Action de l'alarme de redessin, unique par widget. */
    protected abstract String tickAction();

    /** Request codes des PendingIntent, uniques par widget. */
    protected abstract int alarmRequestCode();

    protected abstract int clickRequestCode();

    /** URL du site ouverte au toucher (routée par appUrlOpen côté webview). */
    protected abstract String clickUrl();

    protected abstract Rendered render(Context context, Size size);

    /**
     * True for a widget whose drawing follows the exact size of its frame
     * (text sized to fill the height), and that wants one rendering per size
     * the launcher may show it at. Off by default: the other widgets only
     * tell small from wide, and one rendering does for them.
     */
    protected boolean responsive() {
        return false;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (tickAction().equals(intent.getAction())) {
            requestUpdate(context, getClass());
            return;
        }
        super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        // Le prochain redessin ne dépend que du payload, jamais de la taille :
        // toutes les instances rendent le même instant.
        long tickAt = 0;
        for (int id : appWidgetIds) {
            Rendered rendered = renderFor(context, manager.getAppWidgetOptions(id));
            manager.updateAppWidget(id, rendered.views);
            tickAt = rendered.tickAt;
        }
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        if (tickAt > 0) {
            // RTC sans réveil : si l'appareil dort, le widget se redessinera à
            // l'allumage de l'écran, personne ne le regarde avant.
            alarms.set(AlarmManager.RTC, tickAt, tickIntent(context));
        } else {
            // Plus rien à attendre (fenêtre épuisée, payload absent, plus
            // d'instance) : pas d'alarme fantôme, le prochain payload de l'app
            // relancera tout.
            alarms.cancel(tickIntent(context));
        }
    }

    /** Widget redimensionné : le dessin peut changer de format. */
    @Override
    public void onAppWidgetOptionsChanged(
        Context context, AppWidgetManager manager, int appWidgetId, Bundle newOptions) {
        manager.updateAppWidget(appWidgetId, renderFor(context, newOptions).views);
    }

    /**
     * The rendering for an instance. From Android 12, the launcher lists the
     * exact sizes the widget may be shown at (portrait, landscape, a foldable
     * open or closed): a responsive widget gets one rendering per size, and
     * the launcher picks the one that matches, without asking us again. The
     * single size of the older API is a lower bound (the landscape height,
     * shorter than the portrait one), so a drawing that fills it only fills
     * part of the frame: hence the empty band under the content.
     */
    private Rendered renderFor(Context context, Bundle options) {
        if (responsive() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && options != null) {
            ArrayList<SizeF> sizes = sizesOf(options);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> views = new HashMap<>();
                long tickAt = 0;
                for (SizeF size : withShorterSizes(sizes)) {
                    Rendered rendered = render(context,
                        new Size(Math.round(size.getWidth()), Math.round(size.getHeight())));
                    views.put(size, rendered.views);
                    tickAt = rendered.tickAt;
                }
                return new Rendered(new RemoteViews(views), tickAt);
            }
        }
        return render(context, sizeOf(options));
    }

    /**
     * Shares of the announced height the renderings also cover, besides the
     * height itself.
     */
    private static final float[] SHORTER = {0.9f, 0.8f, 0.7f};

    /**
     * The sizes to render: the ones the launcher announced, then the same
     * widths at shorter heights (`SHORTER`), as long as RemoteViews takes
     * them (16 at most; a launcher lists 2 to 4).
     *
     * The launcher picks, among the renderings, the largest that fits the
     * frame it really draws, measured by itself. Several launchers announce
     * a frame taller than that one: with the announced sizes alone, the only
     * rendering left would hold more lines than the frame, and the last ones
     * would be cut. The shorter renderings give it one that fits.
     */
    static List<SizeF> withShorterSizes(List<SizeF> announced) {
        List<SizeF> sizes = new ArrayList<>();
        for (SizeF size : announced) {
            if (sizes.size() < 16 && !sizes.contains(size)) sizes.add(size);
        }
        for (float share : SHORTER) {
            for (SizeF size : announced) {
                SizeF shorter = new SizeF(size.getWidth(), Math.round(size.getHeight() * share));
                if (sizes.size() < 16 && !sizes.contains(shorter)) sizes.add(shorter);
            }
        }
        return sizes;
    }

    @SuppressWarnings("deprecation")
    private static ArrayList<SizeF> sizesOf(Bundle options) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, SizeF.class);
        }
        return options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarms != null) alarms.cancel(tickIntent(context));
    }

    /**
     * Les dimensions annoncées par le launcher. Un launcher qui n'en dit rien
     * (ou un widget tout juste posé) vaut le petit format : c'est le dessin
     * qui tient dans toutes les tailles.
     */
    private static Size sizeOf(Bundle options) {
        if (options == null) return new Size(0, 0);
        return new Size(
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH),
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT));
    }

    private PendingIntent tickIntent(Context context) {
        Intent intent = new Intent(context, getClass());
        intent.setAction(tickAction());
        return PendingIntent.getBroadcast(
            context, alarmRequestCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * L'accent du payload ("#RRGGBB", le thème choisi par l'utilisateur) ;
     * toute autre forme, y compris l'absence du champ dans un payload d'avant,
     * retombe sur l'accent d'origine.
     */
    protected static int parseAccent(String hex) {
        if (hex == null || hex.isEmpty()) return FALLBACK_ACCENT;
        try {
            return Color.parseColor(hex);
        } catch (IllegalArgumentException e) {
            return FALLBACK_ACCENT;
        }
    }

    protected PendingIntent openAppIntent(Context context) {
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(clickUrl()));
        open.setClass(context, MainActivity.class);
        return PendingIntent.getActivity(
            context, clickRequestCode(), open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * The system font size (1 by default, more for users who enlarged it).
     * The lines written in sp grow with it; a widget that sizes its text
     * from its frame counts them at that size.
     */
    protected static float fontScale(Context context) {
        return context.getResources().getConfiguration().fontScale;
    }

    /**
     * Height of a line of text, in dp per sp of its size at the default
     * font size: about 1.33 with its font padding, a little more for the
     * fallback font of Hebrew text. Used to count the lines a frame holds.
     */
    protected static final float LINE = 1.4f;

    /**
     * Width of a time ("10:40") per dp of bold text, with a little to spare:
     * the times are always five characters (two-digit hours, 24 h).
     */
    protected static final float TIME_WIDTH = 2.9f;

    /** A size kept between two bounds: legible, and never a poster. */
    protected static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(value, max));
    }

    /** La couleur d'une ressource, jour ou nuit selon le mode de l'appareil. */
    protected static int color(Context context, int colorId) {
        return context.getResources().getColor(colorId, context.getTheme());
    }
}
