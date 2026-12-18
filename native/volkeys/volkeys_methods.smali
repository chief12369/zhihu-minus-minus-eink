
# ===== 素笺原生音量键：音量下=点右侧「下一页」，音量上=点左侧「上一页」 =====
# 只在当前界面存在可点的「上一页 / 下一页」翻页区时接管（首页翻页 / 正文阅读器），
# 其它页面（设置、评论区等）照常交给系统调音量。

.method public dispatchKeyEvent(Landroid/view/KeyEvent;)Z
    .locals 4

    invoke-virtual {p1}, Landroid/view/KeyEvent;->getKeyCode()I
    move-result v0

    const/16 v1, 0x18
    if-eq v0, v1, :vol_up
    const/16 v1, 0x19
    if-eq v0, v1, :vol_down

    # 其它按键：清状态并交回默认处理
    const/4 v1, 0x0
    iput-boolean v1, p0, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkKeyHandled:Z
    invoke-super {p0, p1}, Lcom/facebook/react/o;->dispatchKeyEvent(Landroid/view/KeyEvent;)Z
    move-result v1
    return v1

    :vol_up
    const-string v1, "上一页"
    goto :handle_zone

    :vol_down
    const-string v1, "下一页"

    :handle_zone
    invoke-virtual {p1}, Landroid/view/KeyEvent;->getAction()I
    move-result v2

    invoke-virtual {p1}, Landroid/view/KeyEvent;->getRepeatCount()I
    move-result v3

    # 本次长按已被接管：后续重复/抬起一律吞掉，不再翻页
    iget-boolean v0, p0, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkKeyHandled:Z
    if-eqz v0, :fresh
    if-eqz v2, :consume_held
    const/4 v2, 0x0
    iput-boolean v2, p0, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkKeyHandled:Z
    :consume_held
    const/4 v0, 0x1
    return v0

    :fresh
    # 只在首次按下（ACTION_DOWN=0 且 repeatCount=0）时触发一次点按
    if-nez v2, :pass_through
    if-nez v3, :pass_through

    # 查找当前可见的翻页区（按 contentDescription 匹配无障碍标签）
    invoke-virtual {p0}, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->getWindow()Landroid/view/Window;
    move-result-object v0
    invoke-virtual {v0}, Landroid/view/Window;->getDecorView()Landroid/view/View;
    move-result-object v0
    invoke-direct {p0, v0, v1}, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkFindZone(Landroid/view/View;Ljava/lang/String;)Landroid/view/View;
    move-result-object v0
    if-eqz v0, :pass_through

    invoke-direct {p0, v0}, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkTapZone(Landroid/view/View;)V
    const/4 v0, 0x1
    iput-boolean v0, p0, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkKeyHandled:Z
    return v0

    :pass_through
    const/4 v0, 0x0
    iput-boolean v0, p0, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkKeyHandled:Z
    invoke-super {p0, p1}, Lcom/facebook/react/o;->dispatchKeyEvent(Landroid/view/KeyEvent;)Z
    move-result v0
    return v0
.end method

.method private inkFindZone(Landroid/view/View;Ljava/lang/String;)Landroid/view/View;
    .locals 4

    if-eqz p1, :not_found

    invoke-virtual {p1}, Landroid/view/View;->getVisibility()I
    move-result v0
    if-nez v0, :children

    invoke-virtual {p1}, Landroid/view/View;->isShown()Z
    move-result v0
    if-eqz v0, :children

    invoke-virtual {p1}, Landroid/view/View;->getContentDescription()Ljava/lang/CharSequence;
    move-result-object v0
    if-eqz v0, :children
    invoke-virtual {v0}, Ljava/lang/Object;->toString()Ljava/lang/String;
    move-result-object v0
    invoke-virtual {v0, p2}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v0
    if-eqz v0, :children
    return-object p1

    :children
    instance-of v0, p1, Landroid/view/ViewGroup;
    if-eqz v0, :not_found
    check-cast p1, Landroid/view/ViewGroup;
    invoke-virtual {p1}, Landroid/view/ViewGroup;->getChildCount()I
    move-result v0
    add-int/lit8 v1, v0, -0x1

    :loop
    if-ltz v1, :not_found
    invoke-virtual {p1, v1}, Landroid/view/ViewGroup;->getChildAt(I)Landroid/view/View;
    move-result-object v2
    invoke-direct {p0, v2, p2}, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->inkFindZone(Landroid/view/View;Ljava/lang/String;)Landroid/view/View;
    move-result-object v2
    if-eqz v2, :next
    return-object v2

    :next
    add-int/lit8 v1, v1, -0x1
    goto :loop

    :not_found
    const/4 v0, 0x0
    return-object v0
.end method

.method private inkTapZone(Landroid/view/View;)V
    .locals 12

    invoke-virtual {p0}, Lcom/huamu013/ZhihuMinusMinus/MainActivity;->getWindow()Landroid/view/Window;
    move-result-object v0
    invoke-virtual {v0}, Landroid/view/Window;->getDecorView()Landroid/view/View;
    move-result-object v0

    const/4 v1, 0x2
    new-array v1, v1, [I
    invoke-virtual {p1, v1}, Landroid/view/View;->getLocationInWindow([I)V

    const/4 v8, 0x0
    aget v2, v1, v8
    invoke-virtual {p1}, Landroid/view/View;->getWidth()I
    move-result v9
    shr-int/lit8 v9, v9, 0x1
    add-int/2addr v2, v9
    int-to-float v2, v2

    const/4 v8, 0x1
    aget v3, v1, v8
    invoke-virtual {p1}, Landroid/view/View;->getHeight()I
    move-result v9
    shr-int/lit8 v9, v9, 0x1
    add-int/2addr v3, v9
    int-to-float v3, v3

    # 按下：MotionEvent.obtain(downTime, eventTime, ACTION_DOWN, x, y, 0)
    invoke-static {}, Landroid/os/SystemClock;->uptimeMillis()J
    move-result-wide v4

    move-wide v6, v4
    const/4 v8, 0x0
    move v9, v2
    move v10, v3
    const/4 v11, 0x0
    invoke-static/range {v4 .. v11}, Landroid/view/MotionEvent;->obtain(JJIFFI)Landroid/view/MotionEvent;
    move-result-object v6
    invoke-virtual {v0, v6}, Landroid/view/View;->dispatchTouchEvent(Landroid/view/MotionEvent;)Z
    invoke-virtual {v6}, Landroid/view/MotionEvent;->recycle()V

    # 抬起：同一位置 ACTION_UP，触发 RN Pressable 的 onPress
    invoke-static {}, Landroid/os/SystemClock;->uptimeMillis()J
    move-result-wide v6
    const/4 v8, 0x1
    move v9, v2
    move v10, v3
    const/4 v11, 0x0
    invoke-static/range {v4 .. v11}, Landroid/view/MotionEvent;->obtain(JJIFFI)Landroid/view/MotionEvent;
    move-result-object v6
    invoke-virtual {v0, v6}, Landroid/view/View;->dispatchTouchEvent(Landroid/view/MotionEvent;)Z
    invoke-virtual {v6}, Landroid/view/MotionEvent;->recycle()V
    return-void
.end method
